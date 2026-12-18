import type { H3Event } from 'h3';

/**
 * Number of reverse proxies in front of the app that append to
 * X-Forwarded-For (e.g. the DigitalOcean load balancer). Each trusted proxy
 * appends the address it received the request from, so the real client IP is
 * the entry `TRUSTED_PROXY_HOPS` positions from the right. Entries further to
 * the left are supplied by the client and cannot be trusted.
 *
 * Set TRUSTED_PROXY_HOPS=0 if the app is exposed directly (no proxy).
 */
function trustedProxyHops(): number {
  const parsed = parseInt(process.env.TRUSTED_PROXY_HOPS ?? '1', 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 1;
}

/**
 * Resolve the client IP address in a way that can't be spoofed by sending a
 * forged X-Forwarded-For header. Use this for anything security relevant
 * (rate limiting, audit logs).
 */
export function getClientIp(event: H3Event): string {
  const req = event.node.req;
  const socketIp = req.socket?.remoteAddress || 'unknown';
  const hops = trustedProxyHops();

  if (hops === 0) {
    return socketIp;
  }

  const header = req.headers['x-forwarded-for'];
  const raw = Array.isArray(header) ? header.join(',') : header;
  if (!raw) {
    return socketIp;
  }

  const entries = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  // Pick the address appended by the outermost trusted proxy. If there are
  // fewer entries than expected hops, fall back to the left-most entry.
  const index = Math.max(0, entries.length - hops);
  return entries[index] || socketIp;
}
