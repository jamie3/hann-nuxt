import { z } from 'zod';
import { recordAuthEvent } from '../../utils/auth-audit';
import { getPasswordResetService } from '../../service';
import { withErrorHandler } from '../../utils/error-handler';
import { rateLimit } from '../../utils/rate-limiter';
import { requireTurnstile } from '../../utils/turnstile';
import { getClientIp } from '../../utils/client-ip';
import { logger } from '../../lib/logger';

const bodySchema = z.object({
  email: z.email('Enter a valid email address').max(255),
  turnstileToken: z.string().optional(),
});

const RESPONSE = {
  success: true,
  message: 'If an account uses that email address, a password reset link has been sent to it.',
};

/**
 * Public: request a password reset link. The response is the same whether or
 * not the address matches an account, and the lookup and email run after the
 * response so timing doesn't reveal it either.
 */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    rateLimit(event, { max: 5, windowMs: 15 * 60_000, keyPrefix: 'forgot-password' });

    const parsed = bodySchema.safeParse(await readBody(event));
    if (!parsed.success) {
      throw createError({ statusCode: 400, message: parsed.error.issues[0].message });
    }

    await requireTurnstile(parsed.data.turnstileToken);

    // Recorded whether or not the address matches a user, to spot probing
    recordAuthEvent(event, 'password.reset_requested', { details: { email: parsed.data.email } });

    const baseUrl = useRuntimeConfig(event).public.baseUrl;
    const ip = getClientIp(event);

    // Not awaited: the app runs as a long-lived Node server, so the work
    // finishes after the response is sent.
    void getPasswordResetService()
      .requestReset(parsed.data.email, baseUrl, ip)
      .catch((error) => {
        logger.error('Password reset request failed', { error: error?.message });
      });

    return RESPONSE;
  }, 'Forgot password')
);
