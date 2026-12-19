import { z } from 'zod';
import { recordAuthEvent } from '../../utils/auth-audit';
import { getPasswordResetService } from '../../service';
import { withErrorHandler } from '../../utils/error-handler';
import { rateLimit } from '../../utils/rate-limiter';
import { passwordSchema } from '~/utils/passwordPolicy';
import { assertPasswordNotBreached } from '../../utils/breached-password';

const bodySchema = z.object({
  token: z.string().min(1).max(200),
  // Omit to only check whether the token is still valid
  newPassword: passwordSchema.optional(),
});

const INVALID_LINK = 'This reset link is invalid or has expired. Please request a new one.';

/** Public: complete a "forgot password" reset using the emailed token. */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    rateLimit(event, { max: 10, windowMs: 15 * 60_000, keyPrefix: 'reset-password' });

    const parsed = bodySchema.safeParse(await readBody(event));
    if (!parsed.success) {
      throw createError({ statusCode: 400, message: parsed.error.issues[0].message });
    }

    const service = getPasswordResetService();
    const { token, newPassword } = parsed.data;

    if (newPassword === undefined) {
      if (!(await service.isTokenValid(token))) {
        throw createError({ statusCode: 400, message: INVALID_LINK });
      }
      return { success: true, valid: true };
    }

    // Check before using up the single-use token, so a rejected password
    // doesn't force the user to request a new link.
    await assertPasswordNotBreached(newPassword);

    const user = await service.resetPassword(token, newPassword);
    if (!user) {
      throw createError({ statusCode: 400, message: INVALID_LINK });
    }

    recordAuthEvent(event, 'password.reset', { userId: user.id, username: user.username });
    return { success: true };
  }, 'Reset password')
);
