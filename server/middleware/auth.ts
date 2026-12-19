import { logger } from '../lib/logger';
import { getClientIp } from '../utils/client-ip';
import { checkSession, endInvalidSession } from '../utils/session-auth';

// Public API routes that don't require authentication. Matched exactly
// against the decoded request path (no prefix matching).
const PUBLIC_API_ROUTES = new Set([
  '/api/auth/login',
  // Second login step (two-factor code); uses its own short-lived cookie
  '/api/auth/login/verify',
  '/api/auth/logout',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  // nuxt-auth-utils' own session endpoint. GET returns an empty object when
  // signed out (the session plugin validates it via the 'fetch' hook) and
  // DELETE clears the cookie, so both must work without a session: requiring
  // one made logout fail and logged a warning on every signed-out page load.
  '/api/_auth/session',
  '/api/referral/self',
  '/api/referral/professional',
  '/api/health',
  '/api/webhooks/postmark',
]);

// Public dynamic routes: /api/billing/:token (single path segment only)
const PUBLIC_API_PATTERNS = [/^\/api\/billing\/[^/]+$/];

// Routes still allowed while the user must change their password.
const PASSWORD_CHANGE_ALLOWED_ROUTES = new Set(['/api/auth/change-password']);

// Routes still allowed while the user must set up two-factor authentication.
const TWO_FACTOR_SETUP_ALLOWED_ROUTES = new Set([
  '/api/auth/2fa/status',
  '/api/auth/2fa/setup',
  '/api/auth/2fa/enable',
]);

/**
 * Decode the request path the same way h3's router does before matching
 * (percent-decoding everything except %2F), so the auth decision is made on
 * the same path the router will dispatch on. Checking the raw URL allowed
 * bypasses such as `/%61pi/users`.
 */
function decodeRequestPath(url: string): string {
  const qIndex = url.indexOf('?');
  const rawPath = qIndex === -1 ? url : url.slice(0, qIndex);
  try {
    return decodeURIComponent(rawPath.replace(/%25/g, '%2525').replace(/%2F/gi, '%252F'));
  } catch {
    return rawPath;
  }
}

export default defineEventHandler(async (event) => {
  const rawUrl = event.node.req.url || '';
  const path = decodeRequestPath(rawUrl).toLowerCase();

  // Only apply to API routes. Err on the side of protection: collapse repeated
  // slashes (`//api/users`) and also check a fully-decoded form (including
  // %2F) so any path that could reach an API handler is treated as protected.
  const isApiPath = (p: string) => {
    const collapsed = p.replace(/\/{2,}/g, '/');
    return collapsed === '/api' || collapsed.startsWith('/api/');
  };
  let fullyDecoded = path;
  try {
    fullyDecoded = decodeURIComponent(path);
  } catch {
    // keep router-decoded path
  }

  if (!isApiPath(path) && !isApiPath(fullyDecoded)) {
    return;
  }

  const isPublicRoute =
    PUBLIC_API_ROUTES.has(path) || PUBLIC_API_PATTERNS.some((pattern) => pattern.test(path));

  if (isPublicRoute) {
    return;
  }

  // Check authentication, and that the session hasn't been revoked
  // (user disabled/deleted, password changed, roles changed).
  const check = await checkSession(event);

  if (check.status !== 'ok') {
    if (check.status !== 'anonymous') {
      await endInvalidSession(event, check);
    }

    if (check.status === 'expired') {
      logger.info('Session expired', { reason: check.reason, url: rawUrl });
      throw createError({
        statusCode: 401,
        statusMessage: 'Session expired',
        message: 'Your session has expired. Please log in again.',
        data: { code: 'SESSION_EXPIRED' },
      });
    }

    logger.warn('Unauthorized API access attempt', {
      url: rawUrl,
      reason: check.status,
      sourceIp: getClientIp(event),
    });

    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'You must be logged in to access this resource',
    });
  }

  if (check.user.mustChangePassword && !PASSWORD_CHANGE_ALLOWED_ROUTES.has(path)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Password change required',
      message: 'You must change your password before continuing',
      data: { code: 'PASSWORD_CHANGE_REQUIRED' },
    });
  }

  if (check.user.twoFactorSetupRequired && !TWO_FACTOR_SETUP_ALLOWED_ROUTES.has(path)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Two-factor setup required',
      message: 'You must set up two-factor authentication before continuing',
      data: { code: 'TWO_FACTOR_SETUP_REQUIRED' },
    });
  }
});
