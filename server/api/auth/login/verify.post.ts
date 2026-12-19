import { z } from 'zod';
import { recordAuthEvent } from '../../../utils/auth-audit';
import { getTwoFactorService, getUserService } from '../../../service';
import { withErrorHandler } from '../../../utils/error-handler';
import { rateLimit } from '../../../utils/rate-limiter';
import {
  clearLoginChallenge,
  getLoginChallenge,
  startUserSession,
} from '../../../utils/login-session';
import { logger } from '../../../lib/logger';

const bodySchema = z.object({
  // 6-digit app code, or a recovery code (XXXXX-XXXXX)
  code: z.string().trim().min(6).max(20),
});

/** Second login step: the code from the authenticator app (or a recovery code). */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    rateLimit(event, { max: 10, windowMs: 15 * 60_000, keyPrefix: 'login-verify' });

    const parsed = bodySchema.safeParse(await readBody(event));
    if (!parsed.success) {
      throw createError({ statusCode: 400, message: 'Enter the code from your authenticator app' });
    }

    const challenge = await getLoginChallenge(event);
    if (!challenge) {
      throw createError({
        statusCode: 401,
        message: 'Your login timed out. Please enter your username and password again.',
        data: { code: 'LOGIN_CHALLENGE_EXPIRED' },
      });
    }

    const userService = getUserService();
    const now = new Date();
    let row;
    try {
      // Throws 403 if the account was locked or disabled meanwhile
      row = await userService.getForSecondFactor(challenge.userId, challenge.sessionVersion, now);
    } catch (error) {
      await clearLoginChallenge(event);
      throw error;
    }
    if (!row) {
      await clearLoginChallenge(event);
      throw createError({
        statusCode: 401,
        message: 'Your login timed out. Please enter your username and password again.',
        data: { code: 'LOGIN_CHALLENGE_EXPIRED' },
      });
    }

    const result = await getTwoFactorService().verifyLoginCode(row.id, parsed.data.code, now);

    if (!result.ok) {
      const locked = await userService.recordFailedSecondFactor(row, now);
      logger.warn('Wrong two-factor code', { userId: row.id, locked });
      recordAuthEvent(event, 'login.second_factor_failure', {
        userId: row.id,
        username: row.username,
        details: { locked },
      });
      if (locked) {
        await clearLoginChallenge(event);
        throw createError({
          statusCode: 403,
          message:
            'Account is temporarily locked after too many failed login attempts. Try again in 15 minutes.',
        });
      }
      throw createError({ statusCode: 401, message: "That code isn't right. Please try again." });
    }

    await clearLoginChallenge(event);
    await userService.completeLogin(row.id, now);

    const user = (await userService.findUserById(String(row.id)))!;
    const roles = await startUserSession(event, user, row.session_version);
    logger.info('User logged in', { userId: row.id, roles, twoFactor: result.method });
    recordAuthEvent(event, 'login.success', {
      userId: row.id,
      username: row.username,
      details: { twoFactor: result.method },
    });
    if (result.method === 'recovery') {
      recordAuthEvent(event, 'two_factor.recovery_code_used', {
        userId: row.id,
        username: row.username,
        details: { remaining: result.recoveryCodesRemaining },
      });
    }

    return {
      success: true,
      user: { id: user.id, username: user.username, name: user.name },
      mustChangePassword: user.must_change_password,
      ...(result.method === 'recovery'
        ? { recoveryCodesRemaining: result.recoveryCodesRemaining }
        : {}),
    };
  }, 'Two-factor login')
);
