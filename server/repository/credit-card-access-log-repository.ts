import type { Kysely, Insertable, Selectable } from 'kysely';
import type { DB } from '../types/database-types';

export interface CreditCardAccessLogRow extends Selectable<DB['credit_card_access_log']> {}
export interface CreditCardAccessLogInsert extends Insertable<DB['credit_card_access_log']> {}

/**
 * Append-only audit log of credit card access. Intentionally exposes no
 * update/delete operations.
 */
export class CreditCardAccessLogRepository {
  constructor(private db: Kysely<DB>) {}

  async create(data: CreditCardAccessLogInsert): Promise<CreditCardAccessLogRow> {
    return await this.db
      .insertInto('credit_card_access_log')
      .values(data)
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  async findByReferralId(referralId: number): Promise<CreditCardAccessLogRow[]> {
    return await this.db
      .selectFrom('credit_card_access_log')
      .selectAll()
      .where('referral_id', '=', referralId)
      .orderBy('created_at', 'desc')
      .execute();
  }
}
