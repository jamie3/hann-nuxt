import { timingSafeEqual, createHash } from 'crypto';

export const ORIGIN_SECRET_HEADER = 'x-origin-secret';

// Paths reachable without the header: load balancer health checks connect
// to the app directly, not through Cloudflare.
const EXEMPT_PATHS = new Set(['/api/health']);

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/**
 * Whether a request may proceed. When a secret is configured, every request
 * (except health checks) must carry it in the X-Origin-Secret header, which a
 * Cloudflare Transform Rule adds. Requests that reach the server without going
 * through Cloudflare don't have it, so they can't skip Cloudflare's WAF,
 * Turnstile or rate limiting.
 */
export function isOriginRequestAllowed(
  path: string,
  headerValue: string | string[] | undefined,
  secret: string | undefined
): boolean {
  if (!secret) return true;

  const pathname = path.split('?')[0];
  if (EXEMPT_PATHS.has(pathname)) return true;

  const provided = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!provided) return false;

  // Several comma-separated secrets may be configured while rotating.
  // Compare digests so the comparison is constant-time regardless of length.
  const providedDigest = digest(provided);
  return secret
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .some((candidate) => timingSafeEqual(providedDigest, digest(candidate)));
}
