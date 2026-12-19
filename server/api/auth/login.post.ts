import { getTwoFactorService, getUserService } from '../../service';
import { recordAuthEvent } from '../../utils/auth-audit';
import { startLoginChallenge, startUserSession } from '../../utils/login-session';
import { withErrorHandler } from '../../utils/error-handler';
import { env } from '../../utils/env';
import { rateLimit } from '../../utils/rate-limiter';
import { logger } from '../../lib/logger';

export default defineEventHandler(
  withErrorHandler(async (event) => {
    rateLimit(event, { max: 10, windowMs: 60_000, keyPrefix: 'login' });

    const body = await readBody(event);
    const { username, password, turnstileToken } = body;

    if (!username || !password) {
      throw createError({
        statusCode: 400,
        message: 'Username and password are required',
      });
    }

    // Only check Turnstile if it's enabled
    if (env.NUXT_TURNSTILE_ENABLED) {
      if (!turnstileToken) {
        throw createError({
          statusCode: 422,
          statusMessage: 'Token not provided.',
        });
      }

      // Verify Turnstile token
      const { success } = await verifyTurnstileToken(turnstileToken);

      if (!success) {
        throw createError({
          statusCode: 400,
          message: 'Failed to verify CAPTCHA. Please try again.',
        });
      }
    }

    const userService = getUserService();
    let user;
    try {
      user = await userService.authenticateUser(username, password);
    } catch (error: any) {
      // Right password, but the account is locked, disabled or inactive
      if (error?.statusCode === 403) {
        recordAuthEvent(event, 'login.blocked', {
          username: String(username),
          details: { reason: error.message },
        });
      }
      throw error;
    }

    if (!user) {
      recordAuthEvent(event, 'login.failure', { username: String(username) });
      throw createError({
        statusCode: 401,
        message: 'Invalid username or password',
      });
    }

    // Two-factor on: the password was right, now ask for the code
    if (user.twoFactorEnabled) {
      await startLoginChallenge(event, user.id, user.sessionVersion);
      logger.info('Password accepted, awaiting two-factor code', { userId: user.id });
      return { success: true, twoFactorRequired: true };
    }

    const twoFactorService = getTwoFactorService();
    await twoFactorService.startGracePeriod(Number(user.id));
    const twoFactor = await twoFactorService.getStatus(Number(user.id));

    const roles = await startUserSession(event, user, user.sessionVersion);
    logger.info('User logged in', { userId: user.id, roles, twoFactor: false });
    recordAuthEvent(event, 'login.success', {
      userId: user.id,
      username: user.username,
      details: { twoFactor: false },
    });

    return {
      success: true,
      user: { id: user.id, username: user.username, name: user.name },
      mustChangePassword: user.must_change_password,
      // The client offers (or, past the deadline, requires) setting it up
      twoFactorSetup: {
        required: twoFactor.setupRequired,
        deadline: twoFactor.deadline,
      },
    };
  }, 'Login')
);
