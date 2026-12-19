import type { Kysely } from 'kysely';
import { sql } from 'kysely';

/**
 * Stored credit cards and payment links now need the 'billing' role. So that
 * nobody loses access on deploy, every active user gets it once here; admins
 * then remove it from people who don't handle payments (Settings → Edit user).
 */
export async function up(db: Kysely<any>): Promise<void> {
  await db
    .insertInto('user_role')
    .columns(['user_id', 'role'])
    .expression((eb) =>
      eb
        .selectFrom('user as u')
        .select(['u.id', sql.lit('billing').as('role')])
        .where('u.is_deleted', '=', false)
        .where('u.disabled', '=', false)
        .where(({ not, exists, selectFrom }) =>
          not(
            exists(
              selectFrom('user_role as r')
                .select('r.id')
                .whereRef('r.user_id', '=', 'u.id')
                .where('r.role', '=', 'billing')
            )
          )
        )
    )
    .execute();
}

/** Removes every billing role, including ones granted after this migration. */
export async function down(db: Kysely<any>): Promise<void> {
  await db.deleteFrom('user_role').where('role', '=', 'billing').execute();
}
