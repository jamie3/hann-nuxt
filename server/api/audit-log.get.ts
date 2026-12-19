import { z } from 'zod';
import { AuthAuditLogRepository } from '../repository/auth-audit-log-repository';
import { requireAdmin } from '../utils/require-admin';
import { withErrorHandler } from '../utils/error-handler';
import { AUTH_AUDIT_EVENTS } from '~/types/auth-audit-events';

const querySchema = z.object({
  userId: z.coerce.number().int().positive().optional(),
  event: z
    .enum(Object.keys(AUTH_AUDIT_EVENTS) as [string, ...string[]])
    .optional()
    .or(z.literal('').transform(() => undefined)),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/** Admin: account audit log, newest first. Page with `before` = the last id seen. */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    await requireAdmin(event);

    const parsed = querySchema.safeParse(getQuery(event));
    if (!parsed.success) {
      throw createError({ statusCode: 400, message: 'Invalid filter' });
    }
    const { userId, event: type, before, limit } = parsed.data;

    // One extra row tells us whether there is another page
    const rows = await new AuthAuditLogRepository(useDB()).list({
      userId,
      event: type,
      beforeId: before,
      limit: limit + 1,
    });

    return {
      entries: rows.slice(0, limit),
      hasMore: rows.length > limit,
    };
  }, 'Audit log')
);
