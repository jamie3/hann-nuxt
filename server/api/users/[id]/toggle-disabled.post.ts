import { getUserService } from '~/server/service';
import { recordAuthEvent } from '~/server/utils/auth-audit';
import { requireAdmin, ADMIN_ROLE } from '~/server/utils/require-admin';
import { withErrorHandler } from '~/server/utils/error-handler';
import { logger } from '~/server/lib/logger';

/** Admin: disable or re-enable a user. Disabling signs them out everywhere. */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    const admin = await requireAdmin(event);
    const userId = getRouterParam(event, 'id') ?? '';

    const userService = getUserService();
    const user = await userService.findUserById(userId);
    if (!user) {
      throw createError({ statusCode: 404, message: 'User not found' });
    }

    const disable = !user.disabled;

    if (disable) {
      if (String(admin.id) === user.id) {
        throw createError({ statusCode: 400, message: 'You cannot disable your own account' });
      }
      const roles = await userService.getRoles(userId);
      if (roles.includes(ADMIN_ROLE) && (await userService.countActiveWithRole(ADMIN_ROLE)) <= 1) {
        throw createError({ statusCode: 400, message: 'You cannot disable the last admin' });
      }
    }

    await userService.setDisabled(userId, disable);
    logger.info(disable ? 'User disabled' : 'User enabled', { userId, by: admin.id });
    recordAuthEvent(event, disable ? 'user.disabled' : 'user.enabled', {
      userId,
      actorId: admin.id,
      username: user.username,
    });

    return {
      success: true,
      message: `User ${disable ? 'disabled' : 'enabled'} successfully`,
      disabled: disable,
    };
  }, 'Toggle user disabled')
);
