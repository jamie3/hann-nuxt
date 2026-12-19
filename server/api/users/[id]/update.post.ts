import { z } from 'zod';
import { recordAuthEvent } from '~/server/utils/auth-audit';
import { getUserService } from '~/server/service';
import { requireAdminOrSelf } from '~/server/utils/require-admin';
import { withErrorHandler } from '~/server/utils/error-handler';
import { logger } from '~/server/lib/logger';
import { passwordSchema } from '~/utils/passwordPolicy';
import { rateLimit } from '~/server/utils/rate-limiter';

const bodySchema = z.object({
  name: z.string().trim().max(255).nullable().optional(),
  username: z.string().trim().min(3, 'Username must be at least 3 characters').max(255).optional(),
  email: z.email('Invalid email address').max(255).nullable().optional().or(z.literal('')),
  // Admin setting another user's password; they must change it at next login
  password: passwordSchema.optional().or(z.literal('')),
  // Required when changing your own username or email
  currentPassword: z.string().optional(),
});

export default defineEventHandler(
  withErrorHandler(async (event) => {
    rateLimit(event, { max: 20, windowMs: 15 * 60_000, keyPrefix: 'user-update' });

    const userId = getRouterParam(event, 'id') ?? '';
    // Users may edit their own profile; editing anyone else requires admin.
    const actor = await requireAdminOrSelf(event, userId);
    const isSelf = String(actor.id) === String(userId);

    const parsed = bodySchema.safeParse(await readBody(event));
    if (!parsed.success) {
      throw createError({ statusCode: 400, message: parsed.error.issues[0].message });
    }
    const { name, username, email, password, currentPassword } = parsed.data;

    if (password && isSelf) {
      // Changing your own password must go through change-password, which
      // checks the current password.
      throw createError({
        statusCode: 400,
        message: 'Use Change Password on your profile to change your own password',
      });
    }

    const userService = getUserService();
    const existing = await userService.findUserById(userId);
    if (!existing) {
      throw createError({ statusCode: 404, message: 'User not found' });
    }

    // Changing your own login name or email (where password reset links go)
    // needs your password, so a briefly unattended session can't be used to
    // take the account over.
    const changesUsername = username !== undefined && username !== existing.username;
    const changesEmail =
      email !== undefined && (email || null)?.toLowerCase() !== existing.email?.toLowerCase();
    if (isSelf && (changesUsername || changesEmail)) {
      if (!currentPassword || !(await userService.verifyPassword(userId, currentPassword))) {
        throw createError({
          statusCode: 400,
          message: 'Enter your current password to change your username or email',
          data: { code: 'CURRENT_PASSWORD_REQUIRED' },
        });
      }
    }

    const updateData: Record<string, unknown> = {};
    if (name !== undefined) updateData.name = name;
    if (username !== undefined) updateData.username = username;
    if (email !== undefined) updateData.email = email || null;

    try {
      if (Object.keys(updateData).length > 0) {
        await userService.updateUser(userId, updateData);
        // Record which fields changed, and old/new values for login name and email
        const changed: Record<string, unknown> = {};
        if (name !== undefined && (name ?? null) !== existing.name) changed.name = true;
        if (changesUsername) changed.username = { from: existing.username, to: username };
        if (changesEmail) changed.email = { from: existing.email, to: email || null };
        if (Object.keys(changed).length > 0) {
          recordAuthEvent(event, 'user.updated', {
            userId,
            actorId: isSelf ? null : actor.id,
            username: existing.username,
            details: changed,
          });
        }
      }
      if (password) {
        await userService.setPassword(userId, password, { mustChangePassword: true });
        logger.info('Admin set user password', { userId, by: actor.id });
        recordAuthEvent(event, 'password.set_by_admin', {
          userId,
          actorId: actor.id,
          username: existing.username,
        });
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
