import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import type { DB } from '../types/database-types';

/** Two-factor state on the user row, and the user's recovery codes. */
export class TwoFactorRepository {
  constructor(private db: Kysely<DB>) {}

  async findState(userId: number) {
    return await this.db
      .selectFrom('user')
      .select([
        'id',
        'username',
        'name',
        'email',
        'password',
        'totp_secret',
        'totp_enabled_at',
        'totp_last_step',
        'two_factor_deadline',
      ])
      .where('id', '=', userId)
      .executeTakeFirst();
  }

  /** Store a not-yet-confirmed secret (only while two-factor is off). */
  async setPendingSecret(userId: number, encryptedSecret: string): Promise<boolean> {
    const result = await this.db
      .updateTable('user')
      .set({ totp_secret: encryptedSecret, updated_at: new Date() })
      .where('id', '=', userId)
      .where('totp_enabled_at', 'is', null)
      .executeTakeFirst();
    return Number(result.numUpdatedRows) > 0;
  }

  /**
   * Turn two-factor on and store recovery codes, in one transaction. Fails
   * (returns false) if it was turned on meanwhile.
   */
  async enable(userId: number, step: number, recoveryCodeHashes: string[]): Promise<boolean> {
    return await this.db.transaction().execute(async (trx) => {
      const result = await trx
        .updateTable('user')
        .set({ totp_enabled_at: new Date(), totp_last_step: step, updated_at: new Date() })
        .where('id', '=', userId)
        .where('totp_enabled_at', 'is', null)
        .where('totp_secret', 'is not', null)
        .executeTakeFirst();
      if (Number(result.numUpdatedRows) === 0) return false;

      await trx.deleteFrom('user_recovery_code').where('user_id', '=', userId).execute();
      await trx
        .insertInto('user_recovery_code')
        .values(recoveryCodeHashes.map((code_hash) => ({ user_id: userId, code_hash })))
        .execute();
      return true;
    });
  }

  /**
   * Record that a code for `step` was used. Atomic, so two requests racing
   * with the same code can't both succeed.
   */
  async claimStep(userId: number, step: number): Promise<boolean> {
    const result = await this.db
      .updateTable('user')
      .set({ totp_last_step: step })
      .where('id', '=', userId)
      .where((eb) => eb.or([eb('totp_last_step', 'is', null), eb('totp_last_step', '<', step)]))
      .executeTakeFirst();
    return Number(result.numUpdatedRows) > 0;
  }

  /** Use up a recovery code. Atomic: each code works once. */
  async claimRecoveryCode(userId: number, codeHash: string): Promise<boolean> {
    const result = await this.db
      .updateTable('user_recovery_code')
      .set({ used_at: new Date() })
      .where('user_id', '=', userId)
      .where('code_hash', '=', codeHash)
      .where('used_at', 'is', null)
      .executeTakeFirst();
    return Number(result.numUpdatedRows) > 0;
  }

  async countUnusedRecoveryCodes(userId: number): Promise<number> {
    const row = await this.db
      .selectFrom('user_recovery_code')
      .select(sql<number>`count(*)::int`.as('count'))
      .where('user_id', '=', userId)
      .where('used_at', 'is', null)
      .executeTakeFirst();
    return row?.count ?? 0;
  }

  async replaceRecoveryCodes(userId: number, codeHashes: string[]): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx.deleteFrom('user_recovery_code').where('user_id', '=', userId).execute();
      await trx
        .insertInto('user_recovery_code')
        .values(codeHashes.map((code_hash) => ({ user_id: userId, code_hash })))
        .execute();
    });
  }

  async setDeadline(userId: number, deadline: Date): Promise<void> {
    await this.db
      .updateTable('user')
      .set({ two_factor_deadline: deadline })
      .where('id', '=', userId)
      .where('two_factor_deadline', 'is', null)
      .execute();
  }

  /**
   * Admin reset: turn two-factor off, delete recovery codes, require setup
   * again at next login, and sign the user out everywhere.
   */
  async reset(userId: number): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx.deleteFrom('user_recovery_code').where('user_id', '=', userId).execute();
      await trx
        .updateTable('user')
        .set({
          totp_secret: null,
          totp_enabled_at: null,
          totp_last_step: null,
          two_factor_deadline: new Date(),
          session_version: sql<number>`session_version + 1`,
          updated_at: new Date(),
        })
        .where('id', '=', userId)
        .execute();
    });
  }
}
