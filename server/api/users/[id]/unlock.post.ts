import { getUserService } from '~/server/service';
import { recordAuthEvent } from '~/server/utils/auth-audit';
import { requireAdmin } from '~/server/utils/require-admin';
import { withErrorHandler } from '~/server/utils/error-handler';
import { logger } from '~/server/lib/logger';

/** Admin: clear a user's lockout (temporary or permanent). */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    const admin = await requireAdmin(event);
    const userId = getRouterParam(event, 'id') ?? '';

    const userService = getUserService();
    const user = await userService.findUserById(userId);
    if (!user) {
      throw createError({ statusCode: 404, message: 'User not found' });
    }

    await userService.unlock(userId);
    logger.info('User unlocked', { userId, by: admin.id });
    recordAuthEvent(event, 'account.unlocked', {
      userId,
      actorId: admin.id,
      username: user.username,
    });

    return { success: true, message: 'User account unlocked successfully' };
  }, 'Unlock user')
);
