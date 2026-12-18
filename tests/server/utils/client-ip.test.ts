import { describe, it, expect, afterEach } from 'vitest';
import type { H3Event } from 'h3';
import { getClientIp } from '../../../server/utils/client-ip';

function event(xff: string | undefined, socketIp = '10.0.0.1'): H3Event {
  return {
    node: {
      req: {
        headers: xff === undefined ? {} : { 'x-forwarded-for': xff },
        socket: { remoteAddress: socketIp },
      },
    },
  } as unknown as H3Event;
}

describe('getClientIp', () => {
  afterEach(() => {
    delete process.env.TRUSTED_PROXY_HOPS;
  });

  it('uses the entry appended by the trusted proxy, not a client-supplied one', () => {
    // Client sent "X-Forwarded-For: 6.6.6.6"; the proxy appended the real IP.
    expect(getClientIp(event('6.6.6.6, 203.0.113.7'))).toBe('203.0.113.7');
  });

  it('uses the only entry when there is a single proxy and no spoofing', () => {
    expect(getClientIp(event('203.0.113.7'))).toBe('203.0.113.7');
  });

  it('falls back to the socket address without the header', () => {
    expect(getClientIp(event(undefined, '198.51.100.2'))).toBe('198.51.100.2');
  });

  it('ignores the header entirely when TRUSTED_PROXY_HOPS=0', () => {
    process.env.TRUSTED_PROXY_HOPS = '0';
    expect(getClientIp(event('6.6.6.6', '198.51.100.2'))).toBe('198.51.100.2');
  });

  it('supports multiple trusted proxies', () => {
    process.env.TRUSTED_PROXY_HOPS = '2';
    expect(getClientIp(event('6.6.6.6, 203.0.113.7, 10.1.1.1'))).toBe('203.0.113.7');
  });
});
