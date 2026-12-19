import { describe, it, expect } from 'vitest';
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  totpCode,
  totpStep,
  totpUri,
  verifyTotp,
} from '../../../server/utils/totp';

// RFC 6238 appendix B test secret (SHA-1): ASCII "12345678901234567890"
const RFC_SECRET = Buffer.from('12345678901234567890');

describe('totp', () => {
  it('matches the RFC 6238 test vectors', () => {
    const vectors: [number, string][] = [
      [59, '94287082'],
      [1111111109, '07081804'],
      [1111111111, '14050471'],
      [1234567890, '89005924'],
      [2000000000, '69279037'],
      [20000000000, '65353130'],
    ];
    for (const [seconds, code] of vectors) {
      expect(totpCode(RFC_SECRET, totpStep(seconds * 1000), 8)).toBe(code);
    }
  });

  it('round-trips base32', () => {
    expect(base32Encode(RFC_SECRET)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ').equals(RFC_SECRET)).toBe(true);
    expect(base32Decode('gezd gnbv-gy3t')).toEqual(base32Decode('GEZDGNBVGY3T'));
  });

  it('generates 160-bit secrets', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
    expect(generateTotpSecret()).not.toBe(secret);
  });

  describe('verifyTotp', () => {
    const secret = generateTotpSecret();
    const now = 1_800_000_000_000;
    const step = totpStep(now);

    it('accepts the current code and returns its step', () => {
      expect(verifyTotp(secret, totpCode(secret, step), now)).toBe(step);
    });

    it('allows one step of clock drift either way, but not two', () => {
      expect(verifyTotp(secret, totpCode(secret, step - 1), now)).toBe(step - 1);
      expect(verifyTotp(secret, totpCode(secret, step + 1), now)).toBe(step + 1);
      expect(verifyTotp(secret, totpCode(secret, step - 2), now)).toBeNull();
      expect(verifyTotp(secret, totpCode(secret, step + 2), now)).toBeNull();
    });

    it('rejects a code that was already used (replay)', () => {
      const code = totpCode(secret, step);
      expect(verifyTotp(secret, code, now, step)).toBeNull();
      expect(verifyTotp(secret, totpCode(secret, step - 1), now, step)).toBeNull();
      expect(verifyTotp(secret, totpCode(secret, step + 1), now, step)).toBe(step + 1);
    });

    it('rejects wrong and malformed codes', () => {
      const right = totpCode(secret, step);
      const wrong = String((Number(right) + 1) % 1_000_000).padStart(6, '0');
      expect(verifyTotp(secret, wrong, now)).toBeNull();
      expect(verifyTotp(secret, '12345', now)).toBeNull();
      expect(verifyTotp(secret, 'abcdef', now)).toBeNull();
      expect(verifyTotp(secret, '', now)).toBeNull();
    });

    it('ignores spaces in the code', () => {
      const code = totpCode(secret, step);
      expect(verifyTotp(secret, `${code.slice(0, 3)} ${code.slice(3)}`, now)).toBe(step);
    });
  });

  it('builds an otpauth URI', () => {
    const uri = totpUri('ABCDEF', 'alice', 'Hann Psychological');
    expect(uri).toBe(
      'otpauth://totp/Hann%20Psychological%3Aalice?secret=ABCDEF&issuer=Hann+Psychological&algorithm=SHA1&digits=6&period=30'
    );
  });
});
