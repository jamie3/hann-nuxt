import { z } from 'zod';
import { recordAuthEvent } from '~/server/utils/auth-audit';
import { getUserService } from '~/server/service';
import { requireAdmin, ADMIN_ROLE } from '~/server/utils/require-admin';
import { withErrorHandler } from '~/server/utils/error-handler';
import { logger } from '~/server/lib/logger';
import { ROLE_VALUES } from '~/types/roles';

const bodySchema = z.object({
  roles: z.array(z.enum(ROLE_VALUES)).max(ROLE_VALUES.length),
});

/**
 * Admin: replace a user's roles. The user is signed out so the change takes
 * effect immediately.
 */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    const admin = await requireAdmin(event);
    const userId = getRouterParam(event, 'id') ?? '';

    const parsed = bodySchema.safeParse(await readBody(event));
    if (!parsed.success) {
      throw createError({ statusCode: 400, message: 'Invalid roles' });
    }
    const roles = [...new Set(parsed.data.roles)];

    const userService = getUserService();
    const user = await userService.findUserById(userId);
    if (!user) {
      throw createError({ statusCode: 404, message: 'User not found' });
    }

    const current = await userService.getRoles(userId);
    const removingAdmin = current.includes(ADMIN_ROLE) && !roles.includes(ADMIN_ROLE);
    if (removingAdmin) {
      if (String(admin.id) === user.id) {
        throw createError({ statusCode: 400, message: 'You cannot remove your own admin role' });
      }
      if ((await userService.countActiveWithRole(ADMIN_ROLE)) <= 1) {
        throw createError({ statusCode: 400, message: 'You cannot remove the last admin' });
      }
    }

    await userService.setRoles(userId, roles);
    logger.info('User roles changed', { userId, from: current, to: roles, by: admin.id });
    recordAuthEvent(event, 'user.roles_changed', {
      userId,
      actorId: admin.id,
      username: user.username,
      details: { from: current, to: roles },
    });

    return { success: true, roles };
  }, 'Set user roles')
);
