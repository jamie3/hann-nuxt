import { z } from 'zod';
import { recordAuthEvent } from '../../../utils/auth-audit';
import { getTwoFactorService } from '../../../service';
import { withErrorHandler } from '../../../utils/error-handler';
import { rateLimit } from '../../../utils/rate-limiter';
import { logger } from '../../../lib/logger';

const bodySchema = z.object({ code: z.string().trim().min(6).max(10) });

/** Finish two-factor setup with a code from the app. Returns recovery codes, shown once. */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    rateLimit(event, { max: 10, windowMs: 15 * 60_000, keyPrefix: '2fa-enable' });
    const session = await requireUserSession(event);

    const parsed = bodySchema.safeParse(await readBody(event));
    if (!parsed.success) {
      throw createError({ statusCode: 400, message: 'Enter the 6-digit code from your app' });
    }

    const userId = Number(session.user.id);
    const recoveryCodes = await getTwoFactorService().confirmSetup(userId, parsed.data.code);
    logger.info('Two-factor enabled', { userId });
    recordAuthEvent(event, 'two_factor.enabled', {
      userId,
      username: session.user.username as string,
    });

    // The session's copy of the flag is refreshed on the next session fetch;
    // clear it now so the client stops routing to setup.
    await setUserSession(event, { user: { ...session.user, twoFactorSetupRequired: false } });

    return { success: true, recoveryCodes };
  }, 'Two-factor enable')
);
