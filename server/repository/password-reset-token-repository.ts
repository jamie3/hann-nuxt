import type { Kysely, Selectable } from 'kysely';
import type { DB } from '../types/database-types';

export type PasswordResetTokenRow = Selectable<DB['password_reset_token']>;

export class PasswordResetTokenRepository {
  constructor(private db: Kysely<DB>) {}

  async create(data: {
    user_id: number;
    token_hash: string;
    expires_at: Date;
    requested_ip: string | null;
  }): Promise<void> {
    await this.db.insertInto('password_reset_token').values(data).execute();
  }

  /** Mark all of a user's outstanding tokens as used. */
  async invalidateForUser(userId: number): Promise<void> {
    await this.db
      .updateTable('password_reset_token')
      .set({ used_at: new Date() })
      .where('user_id', '=', userId)
      .where('used_at', 'is', null)
      .execute();
  }

  /**
   * Atomically claim an unused, unexpired token: returns its row and marks it
   * used, or returns undefined. Two concurrent requests can't both claim it.
   */
  async claim(tokenHash: string): Promise<PasswordResetTokenRow | undefined> {
    return await this.db
      .updateTable('password_reset_token')
      .set({ used_at: new Date() })
      .where('token_hash', '=', tokenHash)
      .where('used_at', 'is', null)
      .where('expires_at', '>', new Date())
      .returningAll()
      .executeTakeFirst();
  }

  /** Whether a token is currently usable, without claiming it. */
  async isValid(tokenHash: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('password_reset_token')
      .select('id')
      .where('token_hash', '=', tokenHash)
      .where('used_at', 'is', null)
      .where('expires_at', '>', new Date())
      .executeTakeFirst();
    return !!row;
  }
}
