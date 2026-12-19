import { describe, it, expect, beforeEach, vi } from 'vitest';
import bcrypt from 'bcrypt';
import {
  TwoFactorService,
  generateRecoveryCodes,
  hashRecoveryCode,
  isTwoFactorSetupRequired,
} from '../../../server/service/two-factor-service';
import type { TwoFactorRepository } from '../../../server/repository/two-factor-repository';
import { totpCode, totpStep } from '../../../server/utils/totp';

const PASSWORD = 'correct-horse-battery';
const NOW = new Date('2026-12-18T12:00:00Z');

// Stand-in "encryption" so tests can see what was stored
const encrypt = (s: string) => `enc:${s}`;
const decrypt = (s: string) => s.replace(/^enc:/, '');

function makeState(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    username: 'alice',
    name: 'Alice',
    email: 'alice@example.com',
    password: bcrypt.hashSync(PASSWORD, 4),
    totp_secret: null as string | null,
    totp_enabled_at: null as Date | null,
    totp_last_step: null as number | null,
    two_factor_deadline: null as Date | null,
    ...overrides,
  };
}

describe('TwoFactorService', () => {
  let state: ReturnType<typeof makeState>;
  let codes: { hash: string; used: boolean }[];
  let repo: Record<string, ReturnType<typeof vi.fn>>;
  let notifier: { notify: ReturnType<typeof vi.fn> };
  let service: TwoFactorService;

  beforeEach(() => {
    state = makeState();
    codes = [];
    repo = {
      findState: vi.fn(async () => state),
      setPendingSecret: vi.fn(async (_id: number, secret: string) => {
        if (state.totp_enabled_at) return false;
        state.totp_secret = secret;
        return true;
      }),
      enable: vi.fn(async (_id: number, step: number, hashes: string[]) => {
        if (state.totp_enabled_at) return false;
        state.totp_enabled_at = NOW;
        state.totp_last_step = step;
        codes = hashes.map((hash) => ({ hash, used: false }));
        return true;
      }),
      claimStep: vi.fn(async (_id: number, step: number) => {
        if (state.totp_last_step !== null && step <= state.totp_last_step) return false;
        state.totp_last_step = step;
        return true;
      }),
      claimRecoveryCode: vi.fn(async (_id: number, hash: string) => {
        const code = codes.find((c) => c.hash === hash && !c.used);
        if (!code) return false;
        code.used = true;
        return true;
      }),
      countUnusedRecoveryCodes: vi.fn(async () => codes.filter((c) => !c.used).length),
      replaceRecoveryCodes: vi.fn(async (_id: number, hashes: string[]) => {
        codes = hashes.map((hash) => ({ hash, used: false }));
      }),
      setDeadline: vi.fn(),
      reset: vi.fn(),
    };
    notifier = { notify: vi.fn(async () => {}) };
    service = new TwoFactorService(repo as unknown as TwoFactorRepository, {
      encrypt,
      decrypt,
      notifier,
    });
  });

  // Enroll using a code from 5 minutes ago, so codes at NOW are still unused
  async function enroll(): Promise<{ secret: string; recoveryCodes: string[] }> {
    const { secret } = await service.beginSetup(1);
    const earlier = new Date(NOW.getTime() - 5 * 60_000);
    const recoveryCodes = await service.confirmSetup(
      1,
      totpCode(secret, totpStep(earlier.getTime())),
      earlier
    );
    return { secret, recoveryCodes };
  }

  it('stores the secret encrypted and returns a QR code for the app', async () => {
    const setup = await service.beginSetup(1);
    expect(state.totp_secret).toBe(`enc:${setup.secret}`);
    expect(setup.uri).toMatch(/^otpauth:\/\/totp\/.*alice\?secret=/);
    expect(setup.qrSvg).toMatch(/^<svg/);
  });

  it('turns on only with a valid code, and returns 10 recovery codes', async () => {
    const { secret } = await service.beginSetup(1);
    const right = totpCode(secret, totpStep(NOW.getTime()));
    const wrong = String((Number(right) + 1) % 1_000_000).padStart(6, '0');
    await expect(service.confirmSetup(1, wrong, NOW)).rejects.toMatchObject({ statusCode: 400 });
    expect(state.totp_enabled_at).toBeNull();

    const recovery = await service.confirmSetup(1, right, NOW);
    expect(recovery).toHaveLength(10);
    expect(new Set(recovery).size).toBe(10);
    expect(recovery[0]).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    // Only hashes are stored
    expect(codes.map((c) => c.hash)).toEqual(recovery.map(hashRecoveryCode));
    expect(notifier.notify).toHaveBeenCalledWith(expect.anything(), {
      kind: 'two-factor-enabled',
    });
  });

  it("won't replace an active secret (that takes an admin reset)", async () => {
    await enroll();
    await expect(service.beginSetup(1)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('accepts each app code once', async () => {
    const { secret } = await enroll();
    const code = totpCode(secret, totpStep(NOW.getTime()));
    await expect(service.verifyLoginCode(1, code, NOW)).resolves.toEqual({
      ok: true,
      method: 'totp',
    });
    await expect(service.verifyLoginCode(1, code, NOW)).resolves.toEqual({ ok: false });
  });

  it('rejects wrong codes', async () => {
    const { secret } = await enroll();
    const right = totpCode(secret, totpStep(NOW.getTime()));
    const wrong = String((Number(right) + 1) % 1_000_000).padStart(6, '0');
    await expect(service.verifyLoginCode(1, wrong, NOW)).resolves.toEqual({ ok: false });
    await expect(service.verifyLoginCode(1, 'AAAAA-AAAAA', NOW)).resolves.toEqual({ ok: false });
  });

  it('accepts each recovery code once, in any case and spacing, and tells the owner', async () => {
    const { recoveryCodes } = await enroll();
    const messy = ` ${recoveryCodes[3].toLowerCase().replace('-', ' ')} `;
    await expect(service.verifyLoginCode(1, messy, NOW)).resolves.toEqual({
      ok: true,
      method: 'recovery',
      recoveryCodesRemaining: 9,
    });
    await expect(service.verifyLoginCode(1, recoveryCodes[3], NOW)).resolves.toEqual({
      ok: false,
    });
    expect(notifier.notify).toHaveBeenCalledWith(expect.anything(), {
      kind: 'recovery-code-used',
      remaining: 9,
    });
  });

  it('rejects codes for users without two-factor', async () => {
    await expect(service.verifyLoginCode(1, '123456', NOW)).resolves.toEqual({ ok: false });
  });

  it('regenerates recovery codes only with the right password', async () => {
    const { recoveryCodes: old } = await enroll();
    await expect(service.regenerateRecoveryCodes(1, 'wrong')).rejects.toMatchObject({
      statusCode: 400,
    });
    const fresh = await service.regenerateRecoveryCodes(1, PASSWORD);
    expect(fresh).toHaveLength(10);
    await expect(service.verifyLoginCode(1, old[0], NOW)).resolves.toEqual({ ok: false });
    await expect(service.verifyLoginCode(1, fresh[0], NOW)).resolves.toMatchObject({ ok: true });
  });

  it('starts a 7-day grace period by default', async () => {
    await service.startGracePeriod(1, NOW);
    expect(repo.setDeadline).toHaveBeenCalledWith(1, new Date(NOW.getTime() + 7 * 86_400_000));
  });

  it('reports status', async () => {
    state.two_factor_deadline = new Date(NOW.getTime() - 1000);
    await expect(service.getStatus(1, NOW)).resolves.toMatchObject({
      enabled: false,
      setupRequired: true,
    });
    await enroll();
    await expect(service.getStatus(1, NOW)).resolves.toMatchObject({
      enabled: true,
      setupRequired: false,
      deadline: null,
      recoveryCodesRemaining: 10,
    });
  });

  it('admin reset tells the owner', async () => {
    await service.reset(1);
    expect(repo.reset).toHaveBeenCalledWith(1);
    expect(notifier.notify).toHaveBeenCalledWith(expect.anything(), { kind: 'two-factor-reset' });
  });
});

describe('two-factor helpers', () => {
  it('generates distinct, unambiguous recovery codes', () => {
    const codes = generateRecoveryCodes(50);
    expect(new Set(codes).size).toBe(50);
    for (const code of codes) expect(code).not.toMatch(/[01ILO]/);
  });

  it('isTwoFactorSetupRequired', () => {
    const past = new Date(NOW.getTime() - 1);
    const check = (enabled: Date | null, deadline: Date | null) =>
      isTwoFactorSetupRequired({ totp_enabled_at: enabled, two_factor_deadline: deadline }, NOW);
    expect(check(null, null)).toBe(false);
    expect(check(null, past)).toBe(true);
    expect(check(NOW, past)).toBe(false);
  });
});
