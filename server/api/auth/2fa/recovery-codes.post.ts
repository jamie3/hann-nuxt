import { z } from 'zod';
import { recordAuthEvent } from '../../../utils/auth-audit';
import { getTwoFactorService } from '../../../service';
import { withErrorHandler } from '../../../utils/error-handler';
import { rateLimit } from '../../../utils/rate-limiter';
import { logger } from '../../../lib/logger';

const bodySchema = z.object({ currentPassword: z.string().min(1, 'Enter your password') });

/** Replace the signed-in user's recovery codes. Needs their password. */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    rateLimit(event, { max: 5, windowMs: 15 * 60_000, keyPrefix: '2fa-recovery' });
    const session = await requireUserSession(event);

    const parsed = bodySchema.safeParse(await readBody(event));
    if (!parsed.success) {
      throw createError({
        statusCode: 400,
        message: parsed.error.issues[0]?.message ?? 'Enter your password',
      });
    }

    const userId = Number(session.user.id);
    const recoveryCodes = await getTwoFactorService().regenerateRecoveryCodes(
      userId,
      parsed.data.currentPassword
    );
    logger.info('Recovery codes regenerated', { userId });
    recordAuthEvent(event, 'two_factor.recovery_codes_regenerated', {
      userId,
      username: session.user.username as string,
    });
    return { success: true, recoveryCodes };
  }, 'Regenerate recovery codes')
);
