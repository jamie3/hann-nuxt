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

describe('UserService password and access changes', () => {
  let repo: {
    findById: ReturnType<typeof vi.fn>;
    insert: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    updateAndRevokeSessions: ReturnType<typeof vi.fn>;
  };
  let service: UserService;

  beforeEach(() => {
    repo = {
      findById: vi.fn(),
      insert: vi.fn(async (data) => makeRow(data)),
      update: vi.fn(),
      updateAndRevokeSessions: vi.fn(async () => ({ session_version: 4 })),
    };
    service = new UserService(repo as unknown as UserRepository);
  });

  it('createUser hashes the plain password exactly once', async () => {
    await service.createUser(
      { username: 'bob', password: 'temporary-pass-1', name: 'Bob', email: 'b@example.com' },
      { mustChangePassword: true }
    );
    const stored = repo.insert.mock.calls[0][0];
    expect(await bcrypt.compare('temporary-pass-1', stored.password)).toBe(true);
    expect(stored.must_change_password).toBe(true);
  });

  it('changeOwnPassword requires the current password', async () => {
    repo.findById.mockResolvedValue(makeRow());
    await expect(service.changeOwnPassword(1, 'wrong', 'brand-new-password')).rejects.toMatchObject(
      { statusCode: 400 }
    );
    expect(repo.updateAndRevokeSessions).not.toHaveBeenCalled();
  });

  it('changeOwnPassword rejects reusing the current password', async () => {
    repo.findById.mockResolvedValue(makeRow());
    await expect(service.changeOwnPassword(1, PASSWORD, PASSWORD)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('changeOwnPassword revokes sessions, clears the flag and returns the new version', async () => {
    repo.findById.mockResolvedValue(makeRow({ must_change_password: true }));
    await expect(service.changeOwnPassword(1, PASSWORD, 'brand-new-password')).resolves.toBe(4);
    const data = repo.updateAndRevokeSessions.mock.calls[0][1];
    expect(data.must_change_password).toBe(false);
    expect(await bcrypt.compare('brand-new-password', data.password)).toBe(true);
  });

  it('setDisabled(true) revokes sessions; enabling does not', async () => {
    await service.setDisabled(1, true);
    expect(repo.updateAndRevokeSessions).toHaveBeenCalledWith(1, { disabled: true });
    await service.setDisabled(1, false);
    expect(repo.update).toHaveBeenCalledWith(1, { disabled: false });
  });
});
