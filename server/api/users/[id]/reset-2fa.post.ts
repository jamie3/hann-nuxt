import { getTwoFactorService } from '~/server/service';
import { recordAuthEvent } from '~/server/utils/auth-audit';
import { requireAdmin } from '~/server/utils/require-admin';
import { withErrorHandler } from '~/server/utils/error-handler';
import { logger } from '~/server/lib/logger';

/**
 * Admin: turn off a user's two-factor (e.g. lost phone). They are signed out
 * and must set it up again when they next log in. Admins reset their own
 * through another admin, so one stolen admin session can't do it.
 */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    const admin = await requireAdmin(event);
    const userId = Number(getRouterParam(event, 'id'));
    if (!Number.isInteger(userId)) {
      throw createError({ statusCode: 400, message: 'Invalid user ID' });
    }
    if (String(admin.id) === String(userId)) {
      throw createError({
        statusCode: 400,
        message: 'Ask another administrator to reset your two-factor authentication',
      });
    }

    await getTwoFactorService().reset(userId);
    logger.info('Two-factor reset by admin', { userId, by: admin.id });
    recordAuthEvent(event, 'two_factor.reset', { userId, actorId: admin.id });
    return { success: true };
  }, 'Reset two-factor')
);
