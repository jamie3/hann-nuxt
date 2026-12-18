import type { H3Event } from 'h3';
import { useDB } from './db';
import { getClientIp } from './client-ip';
import { CreditCardAccessLogRepository } from '../repository/credit-card-access-log-repository';
import { logger } from '../lib/logger';

export type CardAuditAction =
  | 'reveal' // full card details returned to a staff user
  | 'reveal_denied' // reveal attempted with an incorrect password
  | 'save' // card added/updated by staff
  | 'delete' // card deleted by staff
  | 'billing_link_save'; // card submitted by the client via a payment link

/**
 * Record an access to stored credit card data in the audit log.
 *
 * Throws if the audit row can't be written: callers must call this BEFORE
 * returning card data, so access is never granted without an audit record.
 */
export async function logCardAccess(
  event: H3Event,
  params: { referralId: number; action: CardAuditAction; userId?: number | null }
): Promise<void> {
  const repo = new CreditCardAccessLogRepository(useDB());
  const userAgent = event.node.req.headers['user-agent'];

  await repo.create({
    referral_id: params.referralId,
    user_id: params.userId ?? null,
    action: params.action,
    ip_address: getClientIp(event).slice(0, 100),
    user_agent: typeof userAgent === 'string' ? userAgent.slice(0, 500) : null,
  });

  logger.info('Credit card access', {
    referralId: params.referralId,
    userId: params.userId ?? null,
    action: params.action,
  });
}

/**
 * The authenticated user's numeric id from the session, or throws 401.
 */
export async function requireSessionUserId(event: H3Event): Promise<number> {
  const session = await getUserSession(event);
  const id = parseInt(String((session?.user as { id?: number | string } | undefined)?.id), 10);
  if (!Number.isFinite(id)) {
    throw createError({ statusCode: 401, message: 'You must be logged in' });
  }
  return id;
}
