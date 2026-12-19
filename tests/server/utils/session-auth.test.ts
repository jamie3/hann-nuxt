import { describe, it, expect } from 'vitest';
import { evaluateSession } from '../../../server/utils/session-auth';

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const limits = { idleMs: 60 * MIN, maxAgeMs: 12 * 60 * MIN };

const row = {
  id: 7,
  disabled: false,
  is_deleted: false,
  session_version: 3,
  must_change_password: false,
  totp_enabled_at: null as Date | null,
  two_factor_deadline: null as Date | null,
};

function session(overrides: { loggedInAt?: number; lastSeenAt?: number; version?: number } = {}) {
  return {
    user: { id: '7' },
    loggedInAt: overrides.loggedInAt ?? NOW - 10 * MIN,
    secure: {
      sessionVersion: overrides.version ?? 3,
      lastSeenAt: overrides.lastSeenAt ?? NOW - 30_000,
    },
  };
}

const check = (s: unknown, ...r: [(typeof row | undefined)?]) =>
  evaluateSession(s as never, r.length ? r[0] : row, NOW, limits);

describe('evaluateSession', () => {
  it('accepts a recent session whose version matches', () => {
    expect(check(session())).toEqual({
      status: 'ok',
      user: { id: 7, mustChangePassword: false, twoFactorSetupRequired: false },
      touch: false,
    });
  });

  it('treats a missing session as anonymous', () => {
    expect(check({}).status).toBe('anonymous');
    expect(check(null).status).toBe('anonymous');
  });

  it('revokes after the version is bumped (password/role change)', () => {
    expect(check(session(), { ...row, session_version: 4 }).status).toBe('revoked');
  });

  it('revokes sessions issued before versions existed', () => {
    expect(check({ user: { id: '7' }, loggedInAt: NOW }).status).toBe('revoked');
  });

  it('revokes disabled, deleted and missing users', () => {
    expect(check(session(), { ...row, disabled: true }).status).toBe('revoked');
    expect(check(session(), { ...row, is_deleted: true }).status).toBe('revoked');
    expect(check(session(), undefined).status).toBe('revoked');
  });

  it('reports a pending password change', () => {
    expect(check(session(), { ...row, must_change_password: true })).toMatchObject({
      status: 'ok',
      user: { mustChangePassword: true },
    });
  });

  it('expires a session idle for longer than the idle timeout', () => {
    expect(check(session({ lastSeenAt: NOW - 61 * MIN }))).toEqual({
      status: 'expired',
      reason: 'idle',
    });
    expect(check(session({ lastSeenAt: NOW - 59 * MIN })).status).toBe('ok');
  });

  it('expires an active session after the maximum age', () => {
    expect(check(session({ loggedInAt: NOW - 12 * 60 * MIN - 1, lastSeenAt: NOW }))).toEqual({
      status: 'expired',
      reason: 'max-age',
    });
  });

  it('expires sessions with no login time', () => {
    expect(check({ user: { id: '7' }, secure: { sessionVersion: 3 } }).status).toBe('expired');
  });

  it('falls back to the login time when there is no activity time yet', () => {
    const s = { user: { id: '7' }, loggedInAt: NOW - 61 * MIN, secure: { sessionVersion: 3 } };
    expect(check(s)).toMatchObject({ status: 'expired', reason: 'idle' });
  });

  it('asks for the activity time to be refreshed at most once a minute', () => {
    expect(check(session({ lastSeenAt: NOW - 30_000 }))).toMatchObject({ touch: false });
    expect(check(session({ lastSeenAt: NOW - 2 * MIN }))).toMatchObject({ touch: true });
  });

  it('refreshes often enough for short idle timeouts', () => {
    const short = { idleMs: MIN, maxAgeMs: 12 * 60 * MIN };
    const s = session({ lastSeenAt: NOW - 10_000 });
    expect(evaluateSession(s as never, row, NOW, short)).toMatchObject({ touch: true });
  });

  it('requires two-factor setup only once the deadline has passed', () => {
    const before = { ...row, two_factor_deadline: new Date(NOW + MIN) };
    const after = { ...row, two_factor_deadline: new Date(NOW - MIN) };
    const enrolled = { ...after, totp_enabled_at: new Date(NOW - 60 * MIN) };
    expect(check(session(), before)).toMatchObject({ user: { twoFactorSetupRequired: false } });
    expect(check(session(), after)).toMatchObject({ user: { twoFactorSetupRequired: true } });
    expect(check(session(), enrolled)).toMatchObject({ user: { twoFactorSetupRequired: false } });
  });
});
