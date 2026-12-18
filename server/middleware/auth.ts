import { logger } from '../lib/logger';

// Public API routes that don't require authentication. Matched exactly
// against the decoded request path (no prefix matching).
const PUBLIC_API_ROUTES = new Set([
  '/api/auth/login',
  '/api/auth/logout',
  '/api/referral/self',
  '/api/referral/professional',
  '/api/health',
  '/api/webhooks/postmark',
]);

// Public dynamic routes: /api/billing/:token (single path segment only)
const PUBLIC_API_PATTERNS = [/^\/api\/billing\/[^/]+$/];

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

  // Check authentication
  const session = await getUserSession(event);

  if (!session || !session.user) {
    logger.warn('Unauthorized API access attempt', {
      url: rawUrl,
      sourceIp:
        event.node.req.headers['x-forwarded-for'] ||
        event.node.req.headers['x-real-ip'] ||
        event.node.req.socket.remoteAddress,
    });

    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'You must be logged in to access this resource',
    });
  }

  // User is authenticated, allow the request to continue
});
