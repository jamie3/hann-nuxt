import { z } from 'zod';
import { recordAuthEvent } from '../../utils/auth-audit';
import { getUserService } from '../../service';
import { withErrorHandler } from '../../utils/error-handler';
import { rateLimit } from '../../utils/rate-limiter';
import { logger } from '../../lib/logger';
import { getClientIp } from '../../utils/client-ip';
import { passwordSchema } from '~/utils/passwordPolicy';

const bodySchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: passwordSchema,
});

/**
 * Change the signed-in user's own password. Requires the current password.
 * Other sessions are signed out; this one is kept, with the new version.
 */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    rateLimit(event, { max: 10, windowMs: 15 * 60_000, keyPrefix: 'change-password' });

    const session = await getUserSession(event);
    if (!session.user) {
      throw createError({ statusCode: 401, message: 'You must be logged in' });
    }

    const parsed = bodySchema.safeParse(await readBody(event));
    if (!parsed.success) {
      throw createError({ statusCode: 400, message: parsed.error.issues[0].message });
    }

    const userId = session.user.id;
    const sessionVersion = await getUserService().changeOwnPassword(
      userId,
      parsed.data.currentPassword,
      parsed.data.newPassword
    );

    // Keep the original login time: changing the password doesn't extend
    // the session's maximum lifetime.
    await replaceUserSession(event, {
      user: { ...session.user, mustChangePassword: false },
      secure: { sessionVersion, lastSeenAt: Date.now() },
      loggedInAt: (session.loggedInAt as number | undefined) ?? Date.now(),
    });

    logger.info('User changed password', { userId, ip: getClientIp(event) });
    recordAuthEvent(event, 'password.changed', {
      userId,
      username: session.user.username as string,
    });

    return { success: true };
  }, 'Change password')
);
