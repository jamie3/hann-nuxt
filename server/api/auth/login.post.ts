import { UserRepository } from '../../repository/user-repository';
import { UserService } from '../../service/user-service';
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

    const db = useDB();
    const userRepository = new UserRepository(db);
    const userService = new UserService(userRepository);

    // Authenticate user
    const user = await userService.authenticateUser(username, password);

    if (!user) {
      throw createError({
        statusCode: 401,
        message: 'Invalid username or password',
      });
    }

    // Load the user's roles for client-side gating of admin features.
    const roles = await userService.getRoles(user.id);

    logger.info('User logged in', { userId: user.id, roles });

    // Create session. sessionVersion is checked on every API request so the
    // session can be revoked (see server/utils/session-auth.ts).
    await replaceUserSession(event, {
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
        roles,
        mustChangePassword: user.must_change_password,
      },
      secure: { sessionVersion: user.sessionVersion, lastSeenAt: Date.now() },
      loggedInAt: Date.now(),
    });

    return {
      success: true,
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
      },
      mustChangePassword: user.must_change_password,
    };
  }, 'Login')
);
