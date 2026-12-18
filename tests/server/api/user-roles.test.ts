import { describe, it, expect, beforeEach, vi } from 'vitest';

const state = { adminId: '1', body: {} as unknown, targetId: '2' };

vi.stubGlobal('defineEventHandler', (h: unknown) => h);
vi.stubGlobal('getRouterParam', () => state.targetId);
vi.stubGlobal('readBody', async () => state.body);
vi.stubGlobal('createError', (opts: { statusCode: number; message?: string }) =>
  Object.assign(new Error(opts.message), opts)
);

vi.mock('~/server/utils/require-admin', () => ({
  ADMIN_ROLE: 'admin',
  requireAdmin: async () => ({ id: state.adminId }),
}));

const userService = {
  findUserById: vi.fn(),
  getRoles: vi.fn(),
  countActiveWithRole: vi.fn(),
  setRoles: vi.fn(),
};
vi.mock('~/server/service', () => ({ getUserService: () => userService }));

const { default: setRoles } = await import('../../../server/api/users/[id]/roles.put');
const call = () => setRoles({ path: '/api/users/2/roles', method: 'PUT' } as any);

describe('PUT /api/users/:id/roles', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.adminId = '1';
    state.targetId = '2';
    userService.findUserById.mockImplementation(async (id: string) => ({ id }));
    userService.getRoles.mockResolvedValue(['admin']);
    userService.countActiveWithRole.mockResolvedValue(2);
  });

  it('rejects unknown roles', async () => {
    state.body = { roles: ['superuser'] };
    await expect(call()).rejects.toMatchObject({ statusCode: 400 });
    expect(userService.setRoles).not.toHaveBeenCalled();
  });

  it('grants and removes roles', async () => {
    state.body = { roles: [] };
    await expect(call()).resolves.toEqual({ success: true, roles: [] });
    expect(userService.setRoles).toHaveBeenCalledWith('2', []);
  });

  it('will not let an admin remove their own admin role', async () => {
    state.targetId = '1';
    state.body = { roles: [] };
    await expect(call()).rejects.toMatchObject({ statusCode: 400 });
  });

  it('will not remove the last admin', async () => {
    userService.countActiveWithRole.mockResolvedValue(1);
    state.body = { roles: [] };
    await expect(call()).rejects.toMatchObject({ statusCode: 400 });
    expect(userService.setRoles).not.toHaveBeenCalled();
  });
});
