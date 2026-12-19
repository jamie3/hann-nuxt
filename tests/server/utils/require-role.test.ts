import { describe, it, expect, beforeEach, vi } from 'vitest';

const state = {
  session: {} as Record<string, unknown>,
  roles: [] as string[],
};

vi.stubGlobal('getUserSession', async () => state.session);
vi.stubGlobal('createError', (opts: { statusCode: number; message?: string }) =>
  Object.assign(new Error(opts.message), opts)
);

vi.mock('../../../server/utils/db', () => ({
  useDB: () => ({
    selectFrom: () => ({
      select: () => {
        const filters: Record<string, unknown> = {};
        const q = {
          where: (col: string, _op: string, value: unknown) => {
            filters[col] = value;
            return q;
          },
          executeTakeFirst: async () =>
            state.roles.includes(filters.role as string) ? { id: 1 } : undefined,
        };
        return q;
      },
    }),
  }),
}));

const { requireRole, requireAdmin, BILLING_ROLE } =
  await import('../../../server/utils/require-admin');
const event = { node: { req: { url: '/api/x' } } } as never;

describe('requireRole', () => {
  beforeEach(() => {
    state.session = { user: { id: '7' } };
    state.roles = [];
  });

  it('401s without a session', async () => {
    state.session = {};
    await expect(requireRole(event, BILLING_ROLE)).rejects.toMatchObject({ statusCode: 401 });
  });

  it('403s without the role', async () => {
    state.roles = ['admin'];
    await expect(requireRole(event, BILLING_ROLE)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('returns the user with the role', async () => {
    state.roles = ['billing'];
    await expect(requireRole(event, BILLING_ROLE)).resolves.toEqual({ id: '7' });
  });

  it('requireAdmin needs the admin role (billing is not enough)', async () => {
    state.roles = ['billing'];
    await expect(requireAdmin(event)).rejects.toMatchObject({ statusCode: 403 });
    state.roles = ['admin'];
    await expect(requireAdmin(event)).resolves.toEqual({ id: '7' });
  });
});
