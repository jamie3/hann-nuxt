import type { H3Event } from 'h3';
import { AuthAuditLogRepository } from '../repository/auth-audit-log-repository';
import { getClientIp } from './client-ip';
import { useDB } from './db';
import { logger } from '../lib/logger';
import { AUTH_AUDIT_EVENTS, type AuthAuditEvent } from '~/types/auth-audit-events';

export { AUTH_AUDIT_EVENTS, type AuthAuditEvent };

export interface AuthAuditRecord {
  userId?: string | number | null;
  actorId?: string | number | null;
  username?: string | null;
  details?: Record<string, unknown>;
}

function toId(value: string | number | null | undefined): number | null {
  const n = Number(value);
  return value !== null && value !== undefined && Number.isInteger(n) ? n : null;
}

/** IP and user agent of a request (h3 event, or nuxt's portable event in session hooks). */
function requestInfo(event: unknown): { ip: string | null; userAgent: string | null } {
  if (!event) return { ip: null, userAgent: null };
  const h3 = event as H3Event;
  if (h3.node?.req) {
    const ua = h3.node.req.headers['user-agent'];
    return { ip: getClientIp(h3), userAgent: typeof ua === 'string' ? ua : null };
  }
  const headers = (event as { req?: { headers?: Headers } }).req?.headers;
  return { ip: null, userAgent: headers?.get?.('user-agent') ?? null };
}

/**
 * Record an account or sign-in event. Never throws and never delays the
 * request: a failure to write the audit log is logged, not surfaced.
 */
export function recordAuthEvent(
  event: unknown,
  type: AuthAuditEvent,
  record: AuthAuditRecord = {}
): void {
  const { ip, userAgent } = requestInfo(event);
  const write = async () => {
    await new AuthAuditLogRepository(useDB()).create({
      event: type,
      user_id: toId(record.userId),
      actor_id: toId(record.actorId),
      username: record.username?.slice(0, 255) ?? null,
      ip: ip?.slice(0, 100) ?? null,
      user_agent: userAgent?.slice(0, 500) ?? null,
      details: record.details ? JSON.stringify(record.details) : null,
    });
  };
  void write().catch((error) =>
    logger.error('Failed to write auth audit log', { event: type, error: error?.message })
  );
}
