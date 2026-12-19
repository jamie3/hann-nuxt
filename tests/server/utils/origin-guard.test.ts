import { describe, it, expect } from 'vitest';
import { isOriginRequestAllowed } from '../../../server/utils/origin-guard';

const SECRET = 'cf-origin-secret-value';

describe('isOriginRequestAllowed', () => {
  it('allows everything when no secret is configured', () => {
    expect(isOriginRequestAllowed('/api/users', undefined, undefined)).toBe(true);
    expect(isOriginRequestAllowed('/api/users', undefined, '')).toBe(true);
  });

  it('allows requests carrying the secret', () => {
    expect(isOriginRequestAllowed('/referrals', SECRET, SECRET)).toBe(true);
  });

  it('rejects requests without the secret or with the wrong one', () => {
    expect(isOriginRequestAllowed('/referrals', undefined, SECRET)).toBe(false);
    expect(isOriginRequestAllowed('/referrals', 'wrong', SECRET)).toBe(false);
    expect(isOriginRequestAllowed('/referrals', `${SECRET}x`, SECRET)).toBe(false);
  });

  it('accepts any of several comma-separated secrets (rotation)', () => {
    expect(isOriginRequestAllowed('/', 'old-secret', 'old-secret, new-secret')).toBe(true);
    expect(isOriginRequestAllowed('/', 'new-secret', 'old-secret, new-secret')).toBe(true);
    expect(isOriginRequestAllowed('/', 'other', 'old-secret, new-secret')).toBe(false);
  });

  it('exempts only the exact health check path', () => {
    expect(isOriginRequestAllowed('/api/health', undefined, SECRET)).toBe(true);
    expect(isOriginRequestAllowed('/api/health?x=1', undefined, SECRET)).toBe(true);
    expect(isOriginRequestAllowed('/api/health/../users', undefined, SECRET)).toBe(false);
    expect(isOriginRequestAllowed('/api/healthz', undefined, SECRET)).toBe(false);
  });
});
