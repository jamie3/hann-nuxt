import { describe, it, expect, beforeEach, vi } from 'vitest';

const state = {
  session: {} as Record<string, unknown>,
  row: undefined as Record<string, unknown> | undefined,
};
const clearUserSession = vi.fn();
const setUserSession = vi.fn();

vi.stubGlobal('defineEventHandler', (h: unknown) => h);
vi.stubGlobal('getUserSession', async () => state.session);
vi.stubGlobal('clearUserSession', clearUserSession);
vi.stubGlobal('setUserSession', setUserSession);
vi.stubGlobal('useRuntimeConfig', () => ({
  sessionMaxAgeHours: 12,
  public: { sessionIdleMinutes: 60 },
}));
vi.stubGlobal('createError', (opts: { statusCode: number; message?: string }) =>
  Object.assign(new Error(opts.message), opts)
);

const recordAuthEvent = vi.fn();
vi.mock('../../../server/utils/auth-audit', () => ({ recordAuthEvent }));

vi.mock('../../../server/utils/db', () => ({
  useDB: () => ({
    selectFrom: () => ({
      select: () => ({ where: () => ({ executeTakeFirst: async () => state.row }) }),
    }),
  }),
}));

const { default: auth } = await import('../../../server/middleware/auth');

function event(url: string) {
  return {
    node: { req: { url, headers: {}, socket: { remoteAddress: '127.0.0.1' } } },
    context: {},
  } as any;
}

const validRow = {
  id: 7,
  disabled: false,
  is_deleted: false,
  session_version: 2,
  must_change_password: false,
  totp_enabled_at: null,
  two_factor_deadline: null,
};

describe('auth middleware', () => {
  beforeEach(() => {
    const now = Date.now();
    state.session = {
      user: { id: '7' },
      loggedInAt: now - 5 * 60_000,
      secure: { sessionVersion: 2, lastSeenAt: now - 5 * 60_000 },
    };
    state.row = { ...validRow };
    clearUserSession.mockClear();
    setUserSession.mockClear();
    recordAuthEvent.mockClear();
  });

  it('lets the session endpoint through without a session (logout, SSR)', async () => {
    state.session = {};
    await expect(auth(event('/api/_auth/session'))).resolves.toBeUndefined();
  });

  it('lets password reset endpoints through without a session', async () => {
    state.session = {};
    await expect(auth(event('/api/auth/forgot-password'))).resolves.toBeUndefined();
    await expect(auth(event('/api/auth/reset-password'))).resolves.toBeUndefined();
  });

  it('allows a valid session', async () => {
    await expect(auth(event('/api/referrals'))).resolves.toBeUndefined();
  });

  it('rejects a missing session with 401', async () => {
    state.session = {};
    await expect(auth(event('/api/referrals'))).rejects.toMatchObject({ statusCode: 401 });
    expect(clearUserSession).not.toHaveBeenCalled();
  });

  it('clears and rejects a revoked session (disabled user)', async () => {
    state.row = { ...validRow, disabled: true };
    await expect(auth(event('/api/referrals'))).rejects.toMatchObject({ statusCode: 401 });
    expect(clearUserSession).toHaveBeenCalled();
  });

  it('clears and rejects a session from before a password change', async () => {
    state.row = { ...validRow, session_version: 3 };
    await expect(auth(event('/api/referrals'))).rejects.toMatchObject({ statusCode: 401 });
    expect(clearUserSession).toHaveBeenCalled();
  });

  it('blocks everything but change-password while a password change is required', async () => {
    state.row = { ...validRow, must_change_password: true };
    await expect(auth(event('/api/referrals'))).rejects.toMatchObject({ statusCode: 403 });
    await expect(auth(event('/api/auth/change-password'))).resolves.toBeUndefined();
  });

  it('refreshes the activity time on a valid request', async () => {
    await auth(event('/api/referrals'));
    expect(setUserSession).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ secure: expect.objectContaining({ sessionVersion: 2 }) })
    );
  });

  it('clears an idle session and reports it as expired', async () => {
    const idle = Date.now() - 2 * 60 * 60_000;
    state.session = { ...state.session, secure: { sessionVersion: 2, lastSeenAt: idle } };
    await expect(auth(event('/api/referrals'))).rejects.toMatchObject({
      statusCode: 401,
      data: { code: 'SESSION_EXPIRED' },
    });
    expect(clearUserSession).toHaveBeenCalled();
    expect(recordAuthEvent).toHaveBeenCalledWith(
      expect.anything(),
      'session.expired',
      expect.objectContaining({ userId: '7', details: { reason: 'idle' } })
    );
  });

  it('records revoked sessions', async () => {
    state.row = { ...validRow, session_version: 3 };
    await expect(auth(event('/api/referrals'))).rejects.toMatchObject({ statusCode: 401 });
    expect(recordAuthEvent).toHaveBeenCalledWith(
      expect.anything(),
      'session.revoked',
      expect.objectContaining({ userId: '7' })
    );
  });

  it('records nothing for anonymous requests', async () => {
    state.session = {};
    await expect(auth(event('/api/referrals'))).rejects.toMatchObject({ statusCode: 401 });
    expect(recordAuthEvent).not.toHaveBeenCalled();
  });

  it('clears a session past its maximum age even if active', async () => {
    state.session = { ...state.session, loggedInAt: Date.now() - 13 * 60 * 60_000 };
    await expect(auth(event('/api/referrals'))).rejects.toMatchObject({
      data: { code: 'SESSION_EXPIRED' },
    });
  });

  it('blocks everything but two-factor setup once the setup deadline has passed', async () => {
    state.row = { ...validRow, two_factor_deadline: new Date(Date.now() - 60_000) };
    await expect(auth(event('/api/referrals'))).rejects.toMatchObject({
      statusCode: 403,
      data: { code: 'TWO_FACTOR_SETUP_REQUIRED' },
    });
    await expect(auth(event('/api/auth/2fa/setup'))).resolves.toBeUndefined();
    await expect(auth(event('/api/auth/2fa/enable'))).resolves.toBeUndefined();
  });

  it('lets users in during the setup grace period', async () => {
    state.row = { ...validRow, two_factor_deadline: new Date(Date.now() + 60_000) };
    await expect(auth(event('/api/referrals'))).resolves.toBeUndefined();
  });

  it('lets the second login step through without a session', async () => {
    state.session = {};
    await expect(auth(event('/api/auth/login/verify'))).resolves.toBeUndefined();
  });
});
