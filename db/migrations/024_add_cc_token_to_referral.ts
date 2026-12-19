import type { Kysely } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable('referral')
    .addColumn('cc_token', 'text', (col) => col.unique())
    .addColumn('cc_token_expires_at', 'timestamptz')
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.alterTable('referral').dropColumn('cc_token').execute();
  await db.schema.alterTable('referral').dropColumn('cc_token_expires_at').execute();
}
