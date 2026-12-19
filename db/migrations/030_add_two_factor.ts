import type { Kysely } from 'kysely';
import { sql } from 'kysely';

/**
 * Two-factor authentication (authenticator app codes, RFC 6238 TOTP):
 * - user.totp_secret: the shared secret, encrypted (server/utils/encryption).
 *   Set when setup starts; only used once totp_enabled_at is set.
 * - user.totp_enabled_at: when the user confirmed setup with a valid code.
 * - user.totp_last_step: the last 30-second time step a code was accepted for,
 *   so each code works only once.
 * - user.two_factor_deadline: users without two-factor must set it up by this
 *   time (set at their first login after this change); after it they can't
 *   do anything else until they have.
 * - user_recovery_code: single-use codes for when the phone is lost. Only a
 *   SHA-256 hash of each code is stored.
 */
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable('user')
    .addColumn('totp_secret', 'text')
    .addColumn('totp_enabled_at', 'timestamptz')
    .addColumn('totp_last_step', 'integer')
    .addColumn('two_factor_deadline', 'timestamptz')
    .execute();

  await db.schema
    .createTable('user_recovery_code')
    .addColumn('id', 'serial', (col) => col.primaryKey())
    .addColumn('user_id', 'integer', (col) =>
      col.notNull().references('user.id').onDelete('cascade')
    )
    .addColumn('code_hash', 'varchar(64)', (col) => col.notNull())
    .addColumn('used_at', 'timestamptz')
    .addColumn('created_at', 'timestamptz', (col) =>
      col.defaultTo(sql`CURRENT_TIMESTAMP`).notNull()
    )
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('user_recovery_code').execute();
  await db.schema
    .alterTable('user')
    .dropColumn('totp_secret')
    .dropColumn('totp_enabled_at')
    .dropColumn('totp_last_step')
    .dropColumn('two_factor_deadline')
    .execute();
}
