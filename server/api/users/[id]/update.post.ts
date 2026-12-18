import { z } from 'zod';
import { getUserService } from '~/server/service';
import { requireAdminOrSelf } from '~/server/utils/require-admin';
import { withErrorHandler } from '~/server/utils/error-handler';
import { logger } from '~/server/lib/logger';
import { passwordSchema } from '~/utils/passwordPolicy';

const bodySchema = z.object({
  name: z.string().trim().max(255).nullable().optional(),
  username: z.string().trim().min(3, 'Username must be at least 3 characters').max(255).optional(),
  email: z.email('Invalid email address').max(255).nullable().optional().or(z.literal('')),
  // Admin setting another user's password; they must change it at next login
  password: passwordSchema.optional().or(z.literal('')),
});

export default defineEventHandler(
  withErrorHandler(async (event) => {
    const userId = getRouterParam(event, 'id') ?? '';
    // Users may edit their own profile; editing anyone else requires admin.
    const actor = await requireAdminOrSelf(event, userId);
    const isSelf = String(actor.id) === String(userId);

    const parsed = bodySchema.safeParse(await readBody(event));
    if (!parsed.success) {
      throw createError({ statusCode: 400, message: parsed.error.issues[0].message });
    }
    const { name, username, email, password } = parsed.data;

    if (password && isSelf) {
      // Changing your own password must go through change-password, which
      // checks the current password.
      throw createError({
        statusCode: 400,
        message: 'Use Change Password on your profile to change your own password',
      });
    }

    const userService = getUserService();
    const updateData: Record<string, unknown> = {};
    if (name !== undefined) updateData.name = name;
    if (username !== undefined) updateData.username = username;
    if (email !== undefined) updateData.email = email || null;

    try {
      if (Object.keys(updateData).length > 0) {
        await userService.updateUser(userId, updateData);
      }
      if (password) {
        await userService.setPassword(userId, password, { mustChangePassword: true });
        logger.info('Admin set user password', { userId, by: actor.id });
      }
    } catch (error: any) {
      if (error?.code === '23505') {
        throw createError({ statusCode: 409, message: 'Username or email already exists' });
      }
      throw error;
    }

    const updatedUser = await userService.findUserById(userId);
    if (!updatedUser) {
      throw createError({ statusCode: 404, message: 'User not found' });
    }

    return {
      success: true,
      message: 'User updated successfully',
      user: {
        id: updatedUser.id,
        username: updatedUser.username,
        name: updatedUser.name,
        email: updatedUser.email,
      },
    };
  }, 'Update user')
);
