import type { Kysely } from 'kysely';
import { sql } from 'kysely';

/**
 * Audit trail for access to stored credit card data.
 *
 * Append-only: one row per reveal (successful or denied), save, or delete of
 * a referral's card. Rows are never updated or soft-deleted.
 */
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable('credit_card_access_log')
    .addColumn('id', 'serial', (col) => col.primaryKey())
    // No FK: audit rows must survive deletion of the referral/card/user
    .addColumn('referral_id', 'integer', (col) => col.notNull())
    // Null for actions taken via the public billing link
    .addColumn('user_id', 'integer')
    // reveal | reveal_denied | save | delete | billing_link_save
    .addColumn('action', 'varchar(50)', (col) => col.notNull())
    .addColumn('ip_address', 'varchar(100)')
    .addColumn('user_agent', 'varchar(500)')
    .addColumn('created_at', 'timestamptz', (col) =>
      col.defaultTo(sql`CURRENT_TIMESTAMP`).notNull()
    )
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('credit_card_access_log').execute();
}
