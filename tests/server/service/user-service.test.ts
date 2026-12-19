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
    expect(repo.update).toHaveBeenCalledWith(1, {
      failed_login_attempts: 5,
      locked: true,
      locked_until: expect.any(Date),
    });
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
    expect(repo.update).toHaveBeenCalledWith(1, {
      disabled: false,
      reactivated_at: expect.any(Date),
    });
  });
});

describe('UserService temporary lockouts and notifications', () => {
  const MIN = 60_000;
  let repo: Record<string, ReturnType<typeof vi.fn>>;
  let notifier: { notify: ReturnType<typeof vi.fn> };
  let checkPassword: ReturnType<typeof vi.fn>;
  let service: UserService;

  beforeEach(() => {
    repo = {
      findByUsername: vi.fn(),
      findById: vi.fn(),
      insert: vi.fn(async (data) => makeRow(data)),
      update: vi.fn(async (_id, data) => makeRow(data)),
      updateAndRevokeSessions: vi.fn(async () => makeRow({ session_version: 4 })),
    };
    notifier = { notify: vi.fn(async () => {}) };
    checkPassword = vi.fn(async () => {});
    service = new UserService(repo as unknown as UserRepository, { notifier, checkPassword });
  });

  it('locks for 15 minutes on the 5th failure and emails the owner', async () => {
    repo.findByUsername.mockResolvedValue(makeRow({ failed_login_attempts: 4 }));
    const before = Date.now();
    await service.authenticateUser('alice', 'wrong');
    const until: Date = repo.update.mock.calls[0][1].locked_until;
    expect(until.getTime()).toBeGreaterThanOrEqual(before + 15 * MIN);
    expect(notifier.notify).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'alice@example.com' }),
      expect.objectContaining({ kind: 'account-locked' })
    );
  });

  it('rejects the correct password while temporarily locked, saying when to retry', async () => {
    const lockedUntil = new Date(Date.now() + 10 * MIN);
    repo.findByUsername.mockResolvedValue(makeRow({ locked: true, locked_until: lockedUntil }));
    await expect(service.authenticateUser('alice', PASSWORD)).rejects.toMatchObject({
      statusCode: 403,
      message: expect.stringContaining('Try again in 10 minutes'),
    });
  });

  it('lets the user in once a temporary lock has passed, clearing it', async () => {
    const expired = new Date(Date.now() - MIN);
    repo.findByUsername.mockResolvedValue(
      makeRow({ locked: true, locked_until: expired, failed_login_attempts: 5 })
    );
    await expect(service.authenticateUser('alice', PASSWORD)).resolves.toMatchObject({
      username: 'alice',
    });
    expect(repo.update).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ locked: false, locked_until: null, failed_login_attempts: 0 })
    );
  });

  it('restarts the failure count after a temporary lock has passed', async () => {
    const expired = new Date(Date.now() - MIN);
    repo.findByUsername.mockResolvedValue(
      makeRow({ locked: true, locked_until: expired, failed_login_attempts: 5 })
    );
    await service.authenticateUser('alice', 'wrong');
    expect(repo.update).toHaveBeenCalledWith(1, {
      failed_login_attempts: 1,
      locked: false,
      locked_until: null,
    });
  });

  it('keeps locks set before temporary locks existed until an admin clears them', async () => {
    repo.findByUsername.mockResolvedValue(makeRow({ locked: true, locked_until: null }));
    await expect(service.authenticateUser('alice', PASSWORD)).rejects.toMatchObject({
      message: expect.stringContaining('contact an administrator'),
    });
  });

  it('runs the breached-password check before storing a new password', async () => {
    checkPassword.mockRejectedValue(Object.assign(new Error('breached'), { statusCode: 400 }));
    await expect(
      service.createUser({ username: 'bob', password: 'password123456' })
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.insert).not.toHaveBeenCalled();
  });

  it('emails the owner when their password changes', async () => {
    repo.findById.mockResolvedValue(makeRow());
    await service.changeOwnPassword(1, PASSWORD, 'a-brand-new-password');
    expect(notifier.notify).toHaveBeenCalledWith(expect.anything(), { kind: 'password-changed' });
  });

  it('emails both the old and new address when the email changes', async () => {
    repo.findById.mockResolvedValue(makeRow({ email: 'old@example.com' }));
    repo.update.mockResolvedValue(makeRow({ email: 'new@example.com' }));
    await service.updateUser('1', { email: 'new@example.com' });
    const recipients = notifier.notify.mock.calls.map((c) => c[0].email).sort();
    expect(recipients).toEqual(['new@example.com', 'old@example.com']);
  });

  it('does not email anyone when the email is unchanged', async () => {
    repo.findById.mockResolvedValue(makeRow({ email: 'same@example.com' }));
    repo.update.mockResolvedValue(makeRow({ email: 'SAME@example.com' }));
    await service.updateUser('1', { name: 'New name' });
    expect(notifier.notify).not.toHaveBeenCalled();
  });
});

describe('UserService with two-factor on', () => {
  let repo: Record<string, ReturnType<typeof vi.fn>>;
  let service: UserService;
  const enrolled = { totp_enabled_at: new Date('2026-06-01T00:00:00Z'), session_version: 2 };

  beforeEach(() => {
    repo = { findByUsername: vi.fn(), findById: vi.fn(), update: vi.fn() };
    service = new UserService(repo as unknown as UserRepository);
  });

  it('accepts the password without completing the login', async () => {
    repo.findByUsername.mockResolvedValue(makeRow({ ...enrolled, failed_login_attempts: 3 }));
    await expect(service.authenticateUser('alice', PASSWORD)).resolves.toMatchObject({
      twoFactorEnabled: true,
    });
    // Failed attempts must survive until the code is right, or re-entering the
    // password would reset the count and allow unlimited code guesses
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('counts wrong codes towards the lockout', async () => {
    const row = makeRow({ ...enrolled, failed_login_attempts: 4 });
    repo.findById.mockResolvedValue({
      ...row,
      locked: true,
      locked_until: new Date(Date.now() + 60_000),
    });
    await expect(service.recordFailedSecondFactor(row as never)).resolves.toBe(true);
    expect(repo.update).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ locked: true, failed_login_attempts: 5 })
    );
  });

  it('refuses the second step after the user was signed out everywhere', async () => {
    repo.findById.mockResolvedValue(makeRow({ ...enrolled, session_version: 3 }));
    await expect(service.getForSecondFactor(1, 2)).resolves.toBeNull();
  });

  it('refuses the second step for a locked or disabled account', async () => {
    repo.findById.mockResolvedValue(makeRow({ ...enrolled, disabled: true }));
    await expect(service.getForSecondFactor(1, 2)).rejects.toMatchObject({ statusCode: 403 });
    repo.findById.mockResolvedValue(
      makeRow({ ...enrolled, locked: true, locked_until: new Date(Date.now() + 60_000) })
    );
    await expect(service.getForSecondFactor(1, 2)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('completes the login after the code, clearing failed attempts', async () => {
    await service.completeLogin(1);
    expect(repo.update).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ failed_login_attempts: 0, locked: false, locked_until: null })
    );
  });
});

describe('UserService inactive accounts', () => {
  const DAY = 86_400_000;
  const NOW = new Date('2026-12-18T12:00:00Z');
  let repo: Record<string, ReturnType<typeof vi.fn>>;
  let audit: ReturnType<typeof vi.fn>;
  let service: UserService;

  const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);

  beforeEach(() => {
    repo = {
      findByUsername: vi.fn(),
      findAll: vi.fn(),
      findRoles: vi.fn(async () => []),
      countActiveWithRole: vi.fn(async () => 2),
      update: vi.fn(),
      updateAndRevokeSessions: vi.fn(),
    };
    audit = vi.fn();
    service = new UserService(repo as unknown as UserRepository, {
      audit,
      dormantAfterDays: 90,
    });
  });

  it('measures inactivity from the latest of login, re-enable and creation', () => {
    const created = { created_at: daysAgo(400) };
    expect(
      service.isDormant(makeRow({ ...created, last_login_at: daysAgo(91) }) as never, NOW)
    ).toBe(true);
    expect(
      service.isDormant(makeRow({ ...created, last_login_at: daysAgo(89) }) as never, NOW)
    ).toBe(false);
    expect(
      service.isDormant(
        makeRow({ ...created, last_login_at: daysAgo(200), reactivated_at: daysAgo(5) }) as never,
        NOW
      )
    ).toBe(false);
    // Never logged in: counts from creation
    expect(service.isDormant(makeRow({ created_at: daysAgo(10) }) as never, NOW)).toBe(false);
    expect(service.isDormant(makeRow({ created_at: daysAgo(100) }) as never, NOW)).toBe(true);
  });

  it('is off when dormantAfterDays is 0', () => {
    const off = new UserService(repo as unknown as UserRepository, { dormantAfterDays: 0 });
    expect(off.isDormant(makeRow({ created_at: daysAgo(1000) }) as never, NOW)).toBe(false);
  });

  it('disables inactive accounts, signs them out and records it', async () => {
    repo.findAll.mockResolvedValue([
      makeRow({ id: 1, username: 'old', created_at: daysAgo(300), last_login_at: daysAgo(120) }),
      makeRow({ id: 2, username: 'recent', created_at: daysAgo(300), last_login_at: daysAgo(3) }),
      makeRow({ id: 3, username: 'off', disabled: true, created_at: daysAgo(300) }),
    ]);
    await expect(service.disableDormantAccounts(NOW)).resolves.toEqual(['old']);
    expect(repo.updateAndRevokeSessions).toHaveBeenCalledTimes(1);
    expect(repo.updateAndRevokeSessions).toHaveBeenCalledWith(1, { disabled: true });
    expect(audit).toHaveBeenCalledWith(
      'account.auto_disabled',
      expect.objectContaining({ userId: 1, username: 'old' })
    );
  });

  it('never disables the last active admin', async () => {
    repo.findAll.mockResolvedValue([makeRow({ id: 1, created_at: daysAgo(300) })]);
    repo.findRoles.mockResolvedValue(['admin']);
    repo.countActiveWithRole.mockResolvedValue(1);
    await expect(service.disableDormantAccounts(NOW)).resolves.toEqual([]);
    expect(repo.updateAndRevokeSessions).not.toHaveBeenCalled();
  });

  it('refuses login to an inactive account and disables it', async () => {
    repo.findByUsername.mockResolvedValue(
      makeRow({ created_at: new Date('2020-01-01'), last_login_at: new Date('2020-01-01') })
    );
    await expect(service.authenticateUser('alice', PASSWORD)).rejects.toMatchObject({
      statusCode: 403,
      message: expect.stringContaining('over 90 days'),
    });
    expect(repo.updateAndRevokeSessions).toHaveBeenCalledWith(1, { disabled: true });
  });

  it('re-enabling restarts the inactivity clock', async () => {
    await service.setDisabled(1, false);
    expect(repo.update).toHaveBeenCalledWith(1, {
      disabled: false,
      reactivated_at: expect.any(Date),
    });
  });

  it('records lockouts', async () => {
    repo.findByUsername.mockResolvedValue(
      makeRow({ failed_login_attempts: 4, created_at: daysAgo(1) })
    );
    await service.authenticateUser('alice', 'wrong');
    expect(audit).toHaveBeenCalledWith(
      'account.locked',
      expect.objectContaining({ userId: 1, username: 'alice' })
    );
  });
});
