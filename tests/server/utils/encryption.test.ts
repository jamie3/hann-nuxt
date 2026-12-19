import { describe, it, expect } from 'vitest';
import { encrypt, decrypt } from '../../../server/utils/encryption';

describe('encrypt/decrypt', () => {
  it('round-trips', () => {
    expect(decrypt(encrypt('4111111111111111'))).toBe('4111111111111111');
  });

  it('rejects a truncated authentication tag', () => {
    const [salt, iv, tag, data] = encrypt('4111111111111111').split(':');
    const truncated = Buffer.from(tag, 'base64').subarray(0, 4).toString('base64');
    expect(() => decrypt([salt, iv, truncated, data].join(':'))).toThrow();
  });

  it('rejects tampered ciphertext', () => {
    const [salt, iv, tag, data] = encrypt('4111111111111111').split(':');
    const bytes = Buffer.from(data, 'base64');
    bytes[0] ^= 1;
    expect(() => decrypt([salt, iv, tag, bytes.toString('base64')].join(':'))).toThrow();
  });
});
