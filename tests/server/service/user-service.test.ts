import { describe, it, expect, beforeEach, vi } from 'vitest';
import bcrypt from 'bcrypt';
import { UserService } from '../../../server/service/user-service';
import type { UserRepository } from '../../../server/repository/user-repository';

const PASSWORD = 'correct-horse-battery';

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    username: 'alice',
    password: bcrypt.hashSync(PASSWORD, 4),
    name: 'Alice',
    email: 'alice@example.com',
    locked: false,
    disabled: false,
    failed_login_attempts: 0,
    last_login_at: null,
    is_deleted: false,
    created_at: new Date('2026-01-01T00:00:00Z'),
    updated_at: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

describe('UserService.authenticateUser', () => {
  let repo: { findByUsername: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  let service: UserService;

  beforeEach(() => {
    repo = { findByUsername: vi.fn(), update: vi.fn() };
    service = new UserService(repo as unknown as UserRepository);
  });

  it('returns the user and resets failed attempts on success', async () => {
    repo.findByUsername.mockResolvedValue(makeRow({ failed_login_attempts: 3 }));
    const user = await service.authenticateUser('alice', PASSWORD);
    expect(user?.username).toBe('alice');
    expect(repo.update).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ failed_login_attempts: 0 })
    );
  });

  it('returns null for an unknown user (same as a wrong password)', async () => {
    repo.findByUsername.mockResolvedValue(undefined);
    await expect(service.authenticateUser('nobody', 'x')).resolves.toBeNull();
  });

  it('returns null for a wrong password and counts the attempt', async () => {
    repo.findByUsername.mockResolvedValue(makeRow({ failed_login_attempts: 1 }));
    await expect(service.authenticateUser('alice', 'wrong')).resolves.toBeNull();
    expect(repo.update).toHaveBeenCalledWith(1, { failed_login_attempts: 2 });
  });

  it('locks the account on the 5th failure without revealing it', async () => {
    repo.findByUsername.mockResolvedValue(makeRow({ failed_login_attempts: 4 }));
    await expect(service.authenticateUser('alice', 'wrong')).resolves.toBeNull();
    expect(repo.update).toHaveBeenCalledWith(1, { failed_login_attempts: 5, locked: true });
  });

  it('does not reveal locked/disabled status for a wrong password', async () => {
    repo.findByUsername.mockResolvedValue(makeRow({ locked: true }));
    await expect(service.authenticateUser('alice', 'wrong')).resolves.toBeNull();
    repo.findByUsername.mockResolvedValue(makeRow({ disabled: true }));
    await expect(service.authenticateUser('alice', 'wrong')).resolves.toBeNull();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('reports locked/disabled with 403 only when the password is correct', async () => {
    repo.findByUsername.mockResolvedValue(makeRow({ locked: true }));
    await expect(service.authenticateUser('alice', PASSWORD)).rejects.toMatchObject({
      statusCode: 403,
    });
    repo.findByUsername.mockResolvedValue(makeRow({ disabled: true }));
    await expect(service.authenticateUser('alice', PASSWORD)).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});
