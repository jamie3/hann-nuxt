import type { Kysely } from 'kysely';
import { sql } from 'kysely';

/**
 * Account security:
 * - user.session_version: stored in each session at login and checked on every
 *   API request. Bumping it (password change, disable, role change) signs the
 *   user out everywhere.
 * - user.must_change_password: set when an admin creates a user or sets their
 *   password; the user must choose their own password before doing anything else.
 * - password_reset_token: single-use "forgot password" tokens. Only a SHA-256
 *   hash of the token is stored.
 */
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable('user')
    .addColumn('session_version', 'integer', (col) => col.defaultTo(0).notNull())
    .addColumn('must_change_password', 'boolean', (col) => col.defaultTo(false).notNull())
    .execute();

  await db.schema
    .createTable('password_reset_token')
    .addColumn('id', 'serial', (col) => col.primaryKey())
    .addColumn('user_id', 'integer', (col) =>
      col.notNull().references('user.id').onDelete('cascade')
    )
    .addColumn('token_hash', 'varchar(64)', (col) => col.notNull().unique())
    .addColumn('expires_at', 'timestamptz', (col) => col.notNull())
    .addColumn('used_at', 'timestamptz')
    .addColumn('requested_ip', 'varchar(100)')
    .addColumn('created_at', 'timestamptz', (col) =>
      col.defaultTo(sql`CURRENT_TIMESTAMP`).notNull()
    )
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('password_reset_token').execute();
  await db.schema
    .alterTable('user')
    .dropColumn('session_version')
    .dropColumn('must_change_password')
    .execute();
}
