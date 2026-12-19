import { describe, it, expect, vi, afterEach } from 'vitest';
import { createHash } from 'crypto';
import {
  isPasswordBreached,
  assertPasswordNotBreached,
} from '../../../server/utils/breached-password';

const sha1 = (p: string) => createHash('sha1').update(p).digest('hex').toUpperCase();

function rangeResponse(lines: string[], status = 200) {
  return vi.fn(async () => new Response(lines.join('\r\n'), { status })) as unknown as typeof fetch;
}

describe('isPasswordBreached', () => {
  afterEach(() => {
    delete process.env.BREACHED_PASSWORD_CHECK;
  });

  it('sends only the first 5 characters of the hash', async () => {
    const fetchImpl = rangeResponse([]);
    await isPasswordBreached('correct horse battery staple', fetchImpl);
    const url = (fetchImpl as any).mock.calls[0][0] as string;
    const hash = sha1('correct horse battery staple');
    expect(url).toBe(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`);
    expect(url).not.toContain(hash.slice(5));
  });

  it('finds a breached password', async () => {
    const hash = sha1('password123');
    const fetchImpl = rangeResponse([
      '0000000000000000000000000000000000A:1',
      `${hash.slice(5)}:12345`,
    ]);
    await expect(isPasswordBreached('password123', fetchImpl)).resolves.toBe(true);
  });

  it('ignores padding entries with a count of 0', async () => {
    const hash = sha1('unique-password-xyz');
    const fetchImpl = rangeResponse([`${hash.slice(5)}:0`]);
    await expect(isPasswordBreached('unique-password-xyz', fetchImpl)).resolves.toBe(false);
  });

  it('returns null (unknown) when the service fails', async () => {
    const failing = vi.fn(async () => {
      throw new Error('network');
    }) as unknown as typeof fetch;
    await expect(isPasswordBreached('x', failing)).resolves.toBeNull();
    await expect(isPasswordBreached('x', rangeResponse([], 503))).resolves.toBeNull();
  });

  it('assertPasswordNotBreached throws a 400 for breached passwords only', async () => {
    const hash = sha1('password123');
    await expect(
      assertPasswordNotBreached('password123', rangeResponse([`${hash.slice(5)}:9`]))
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      assertPasswordNotBreached('password123', rangeResponse([], 503))
    ).resolves.toBeUndefined();
  });

  it('can be turned off', async () => {
    process.env.BREACHED_PASSWORD_CHECK = 'false';
    const fetchImpl = rangeResponse([]);
    await assertPasswordNotBreached('password123', fetchImpl);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
