import type { Insertable, Kysely } from 'kysely';
import type { DB } from '../types/database-types';

export type AuthAuditInsert = Insertable<DB['auth_audit_log']>;

export interface AuthAuditEntry {
  id: number;
  event: string;
  created_at: Date;
  user_id: number | null;
  user_name: string | null;
  username: string | null;
  actor_id: number | null;
  actor_name: string | null;
  ip: string | null;
  user_agent: string | null;
  details: unknown;
}

export interface AuthAuditQuery {
  userId?: number;
  event?: string;
  // Entries older than this id (for "load more")
  beforeId?: number;
  limit: number;
}

/**
 * Append-only audit log of account and sign-in events. Intentionally exposes
 * no update or delete operations.
 */
export class AuthAuditLogRepository {
  constructor(private db: Kysely<DB>) {}

  async create(entry: AuthAuditInsert): Promise<void> {
    await this.db.insertInto('auth_audit_log').values(entry).execute();
  }

  async list(query: AuthAuditQuery): Promise<AuthAuditEntry[]> {
    let q = this.db
      .selectFrom('auth_audit_log as log')
      .leftJoin('user as u', 'u.id', 'log.user_id')
      .leftJoin('user as actor', 'actor.id', 'log.actor_id')
      .select([
        'log.id',
        'log.event',
        'log.created_at',
        'log.user_id',
        'u.name as user_name',
        'log.username',
        'log.actor_id',
        'actor.name as actor_name',
        'log.ip',
        'log.user_agent',
        'log.details',
      ])
      .orderBy('log.id', 'desc')
      .limit(query.limit);

    if (query.userId !== undefined) q = q.where('log.user_id', '=', query.userId);
    if (query.event) q = q.where('log.event', '=', query.event);
    if (query.beforeId !== undefined) q = q.where('log.id', '<', query.beforeId);

    return (await q.execute()) as AuthAuditEntry[];
  }
}
