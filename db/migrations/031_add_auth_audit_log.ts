import type { Kysely } from 'kysely';
import { sql } from 'kysely';

/**
 * - auth_audit_log: append-only record of sign-ins, failed attempts,
 *   lockouts, password and two-factor changes, and admin changes to users,
 *   with who did it and from where. Rows are kept when users are deleted.
 * - user.reactivated_at: when an admin last re-enabled the account. Accounts
 *   unused for DORMANT_ACCOUNT_DAYS are disabled; re-enabling restarts the
 *   clock from here.
 */
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable('auth_audit_log')
    .addColumn('id', 'serial', (col) => col.primaryKey())
    .addColumn('event', 'varchar(64)', (col) => col.notNull())
    // The account the event is about
    .addColumn('user_id', 'integer', (col) => col.references('user.id').onDelete('set null'))
    // Who did it, when not the user themselves (an admin)
    .addColumn('actor_id', 'integer', (col) => col.references('user.id').onDelete('set null'))
    // Username as entered (failed logins) or at the time
    .addColumn('username', 'varchar(255)')
    .addColumn('ip', 'varchar(100)')
    .addColumn('user_agent', 'varchar(500)')
    .addColumn('details', 'jsonb')
    .addColumn('created_at', 'timestamptz', (col) =>
      col.defaultTo(sql`CURRENT_TIMESTAMP`).notNull()
    )
    .execute();

  await db.schema.alterTable('user').addColumn('reactivated_at', 'timestamptz').execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.alterTable('user').dropColumn('reactivated_at').execute();
  await db.schema.dropTable('auth_audit_log').execute();
}
