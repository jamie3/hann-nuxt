import type { Kysely } from 'kysely';

/**
 * Temporary lockouts: after too many failed logins an account is locked until
 * locked_until, then unlocks by itself. A lock with no locked_until (set
 * before this migration) stays until an admin unlocks it.
 */
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.alterTable('user').addColumn('locked_until', 'timestamptz').execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.alterTable('user').dropColumn('locked_until').execute();
}
