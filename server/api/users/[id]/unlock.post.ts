import { getUserService } from '~/server/service';
import { requireAdmin } from '~/server/utils/require-admin';
import { withErrorHandler } from '~/server/utils/error-handler';
import { logger } from '~/server/lib/logger';

/** Admin: clear a user's lockout (temporary or permanent). */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    const admin = await requireAdmin(event);
    const userId = getRouterParam(event, 'id') ?? '';

    const userService = getUserService();
    if (!(await userService.findUserById(userId))) {
      throw createError({ statusCode: 404, message: 'User not found' });
    }

    await userService.unlock(userId);
    logger.info('User unlocked', { userId, by: admin.id });

    return { success: true, message: 'User account unlocked successfully' };
  }, 'Unlock user')
);
