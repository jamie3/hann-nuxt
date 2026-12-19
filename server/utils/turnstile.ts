import { env } from './env';

/**
 * Require a valid Cloudflare Turnstile token when Turnstile is enabled.
 * A missing token is rejected: it must not be possible to skip the CAPTCHA by
 * simply omitting the field.
 */
export async function requireTurnstile(token: unknown): Promise<void> {
  if (!env.NUXT_TURNSTILE_ENABLED) {
    return;
  }

  if (typeof token !== 'string' || !token) {
    throw createError({
      statusCode: 422,
      message: 'CAPTCHA token not provided. Please complete the CAPTCHA.',
    });
  }

  const { success } = await verifyTurnstileToken(token);

  if (!success) {
    throw createError({
      statusCode: 400,
      message: 'Failed to verify CAPTCHA. Please try again.',
    });
  }
}
