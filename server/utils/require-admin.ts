import type { H3Event } from 'h3';
import { useDB } from './db';
import { logger } from '../lib/logger';

export const ADMIN_ROLE = 'admin';
// Stored credit cards and payment links
export const BILLING_ROLE = 'billing';

/**
 * Check whether a user has a given role.
 */
export async function userHasRole(userId: number, role: string): Promise<boolean> {
  const db = useDB();
  const match = await db
    .selectFrom('user_role')
    .select('id')
    .where('user_id', '=', userId)
    .where('role', '=', role)
    .executeTakeFirst();

  return !!match;
}

/**
 * Ensure the current session belongs to a signed-in user holding `role`.
 *
 * Throws 401 if there is no session and 403 if the user lacks the role.
 * Returns the session user on success. Roles are checked against the
 * database on every call, so revoking one takes effect immediately.
 */
export async function requireRole(event: H3Event, role: string) {
  const session = await getUserSession(event);

  if (!session || !session.user) {
    throw createError({
      statusCode: 401,
      message: 'You must be logged in to access this resource',
    });
  }

  const userId = Number(session.user.id);
  if (!(await userHasRole(userId, role))) {
    logger.warn('Forbidden access attempt', { userId, role, url: event.node.req.url });

    throw createError({
      statusCode: 403,
      message: 'You do not have permission to perform this action',
    });
  }

  return session.user;
}

/**
 * Ensure the current session belongs to an authenticated admin user.
 *
 * Throws 401 if there is no session and 403 if the user is not an admin.
 * Returns the session user on success.
 */
export async function requireAdmin(event: H3Event) {
  return await requireRole(event, ADMIN_ROLE);
}

/**
 * Ensure the current session belongs to either an admin or the user identified
 * by `targetUserId` (e.g. a user editing their own profile).
 *
 * Throws 401 if there is no session and 403 otherwise.
 */
export async function requireAdminOrSelf(event: H3Event, targetUserId: string | number) {
  const session = await getUserSession(event);

  if (!session || !session.user) {
    throw createError({
      statusCode: 401,
      message: 'You must be logged in to access this resource',
    });
  }

  const userId = (session.user as { id: number | string }).id;
  if (String(userId) === String(targetUserId)) {
    return session.user;
  }

  return await requireAdmin(event);
}
