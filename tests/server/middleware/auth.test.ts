import { describe, it, expect, beforeEach, vi } from 'vitest';

const state = {
  session: {} as Record<string, unknown>,
  row: undefined as Record<string, unknown> | undefined,
};
const clearUserSession = vi.fn();

vi.stubGlobal('defineEventHandler', (h: unknown) => h);
vi.stubGlobal('getUserSession', async () => state.session);
vi.stubGlobal('clearUserSession', clearUserSession);
vi.stubGlobal('createError', (opts: { statusCode: number; message?: string }) =>
  Object.assign(new Error(opts.message), opts)
);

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
};

describe('auth middleware', () => {
  beforeEach(() => {
    state.session = { user: { id: '7' }, secure: { sessionVersion: 2 } };
    state.row = { ...validRow };
    clearUserSession.mockClear();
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
});
