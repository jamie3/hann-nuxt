import { isOriginRequestAllowed, ORIGIN_SECRET_HEADER } from '../utils/origin-guard';
import { getClientIp } from '../utils/client-ip';
import { logger } from '../lib/logger';

/**
 * Reject requests that didn't come through Cloudflare. Off unless
 * CLOUDFLARE_ORIGIN_SECRET is set (see README, "Cloudflare-only origin").
 * Runs before every other middleware.
 */
export default defineEventHandler((event) => {
  const secret = process.env.CLOUDFLARE_ORIGIN_SECRET;
  const path = event.node.req.url || '/';

  if (isOriginRequestAllowed(path, event.node.req.headers[ORIGIN_SECRET_HEADER], secret)) {
    // The header is left in place: SSR's internal API calls forward the
    // incoming request's headers and pass through this middleware again.
    return;
  }

  logger.warn('Request did not come through Cloudflare', {
    path: path.split('?')[0],
    sourceIp: getClientIp(event),
  });

  throw createError({ statusCode: 403, statusMessage: 'Forbidden' });
});
