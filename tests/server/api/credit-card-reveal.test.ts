import { describe, it, expect, beforeEach, vi } from 'vitest';
import bcrypt from 'bcrypt';
import { encrypt } from '../../../server/utils/encryption';

// ---- Nitro auto-import stubs -------------------------------------------------
const state = {
  sessionUserId: 7 as number | null,
  hasBilling: true,
  body: {} as unknown,
  routerId: '42',
};

vi.stubGlobal('defineEventHandler', (h: unknown) => h);
vi.stubGlobal('getRouterParam', () => state.routerId);
vi.stubGlobal('readBody', async () => state.body);
vi.stubGlobal('getUserSession', async () =>
  state.sessionUserId === null ? {} : { user: { id: String(state.sessionUserId) } }
);
vi.stubGlobal('createError', (opts: { statusCode: number; message?: string }) =>
  Object.assign(new Error(opts.message), opts)
);

// ---- Module mocks ----------------------------------------------------------
const PASSWORD = 'staff-password-123';
const userRow = { password: bcrypt.hashSync(PASSWORD, 4), locked: false, disabled: false };

// Both specifiers resolve to the same module, so they must share one fake:
// with different fakes, which one the route got depended on load order.
const fakeDb = vi.hoisted(() => ({
  useDB: () => ({
    selectFrom: () => ({
      select: () => ({ where: () => ({ executeTakeFirst: async () => userRowRef.current }) }),
    }),
  }),
}));
const userRowRef = vi.hoisted(() => ({ current: undefined as unknown }));
userRowRef.current = userRow;
vi.mock('~/server/utils/db', () => fakeDb);
vi.mock('../../../server/utils/db', () => fakeDb);

const card = {
  id: 1,
  referral_id: 42,
  card_number_encrypted: encrypt('4111111111111111'),
  expiry_encrypted: encrypt('12/30'),
  cvv_encrypted: encrypt('123'),
  created_at: new Date('2026-01-01T00:00:00Z'),
  updated_at: new Date('2026-01-01T00:00:00Z'),
};
vi.mock('~/server/repository/credit-card-repository', () => ({
  CreditCardRepository: class {
    findByReferralId = async () => card;
  },
}));

// Role check: 401 without a session, 403 without the billing role
vi.mock('~/server/utils/require-admin', () => ({
  BILLING_ROLE: 'billing',
  requireRole: async (_event: unknown, role: string) => {
    if (state.sessionUserId === null) {
      throw Object.assign(new Error('Not logged in'), { statusCode: 401 });
    }
    if (role === 'billing' && !state.hasBilling) {
      throw Object.assign(new Error('Forbidden'), { statusCode: 403 });
    }
    return { id: String(state.sessionUserId) };
  },
}));

const auditCreate = vi.fn();
vi.mock('../../../server/repository/credit-card-access-log-repository', () => ({
  CreditCardAccessLogRepository: class {
    create = auditCreate;
  },
}));

const { default: reveal } =
  await import('../../../server/api/referral/[id]/credit-card/reveal.post');
const { default: getMasked } = await import('../../../server/api/referral/[id]/credit-card.get');

let ipCounter = 0;
function fakeEvent() {
  // Unique IP per call so the rate limiter doesn't interfere between tests
  return {
    path: '/api/referral/42/credit-card/reveal',
    method: 'POST',
    node: {
      req: {
        url: '/api/referral/42/credit-card/reveal',
        headers: { 'user-agent': 'vitest' },
        socket: { remoteAddress: `10.0.0.${++ipCounter}` },
      },
    },
  } as any;
}

describe('POST /api/referral/:id/credit-card/reveal', () => {
  beforeEach(() => {
    auditCreate.mockReset();
    auditCreate.mockResolvedValue({});
    state.sessionUserId = 7;
    state.hasBilling = true;
  });

  it('requires the billing role, and logs nothing without it', async () => {
    state.hasBilling = false;
    state.body = { password: PASSWORD };
    await expect(reveal(fakeEvent())).rejects.toMatchObject({ statusCode: 403 });
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('rejects a wrong password and logs the denied attempt', async () => {
    state.body = { password: 'wrong' };
    await expect(reveal(fakeEvent())).rejects.toMatchObject({ statusCode: 403 });
    expect(auditCreate).toHaveBeenCalledTimes(1);
    expect(auditCreate.mock.calls[0][0]).toMatchObject({
      referral_id: 42,
      user_id: 7,
      action: 'reveal_denied',
    });
  });

  it('returns full card details for the correct password and logs the reveal', async () => {
    state.body = { password: PASSWORD };
    const result: any = await reveal(fakeEvent());
    expect(result.creditCard).toEqual({
      card_number: '4111111111111111',
      expiry: '12/30',
      cvv: '123',
    });
    expect(auditCreate).toHaveBeenCalledTimes(1);
    expect(auditCreate.mock.calls[0][0]).toMatchObject({ user_id: 7, action: 'reveal' });
  });

  it('reveals nothing if the audit log cannot be written', async () => {
    state.body = { password: PASSWORD };
    auditCreate.mockRejectedValue(new Error('db down'));
    await expect(reveal(fakeEvent())).rejects.toMatchObject({ statusCode: 500 });
  });

  it('requires a password', async () => {
    state.body = {};
    await expect(reveal(fakeEvent())).rejects.toMatchObject({ statusCode: 400 });
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('requires a session', async () => {
    state.sessionUserId = null;
    state.body = { password: PASSWORD };
    await expect(reveal(fakeEvent())).rejects.toMatchObject({ statusCode: 401 });
  });
});

describe('GET /api/referral/:id/credit-card', () => {
  beforeEach(() => {
    state.sessionUserId = 7;
    state.hasBilling = true;
  });

  it('requires the billing role', async () => {
    state.hasBilling = false;
    await expect(getMasked(fakeEvent())).rejects.toMatchObject({ statusCode: 403 });
  });

  it('returns only masked card data', async () => {
    const result: any = await getMasked(fakeEvent());
    expect(result.creditCard.card_number_masked).toBe('**** **** **** 1111');
    expect(result.creditCard.expiry).toBe('12/30');
    expect(JSON.stringify(result)).not.toContain('4111111111111111');
    expect(result.creditCard).not.toHaveProperty('cvv');
    expect(result.creditCard).not.toHaveProperty('card_number');
  });
});
