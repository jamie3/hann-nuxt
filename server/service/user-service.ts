import type { UserRepository, UserRow } from '../repository/user-repository';
import type { User, NewUser } from '../types/user-types';
import bcrypt from 'bcrypt';

/**
 * Error carrying an HTTP status; the API error handler passes 4xx messages
 * through to the client unchanged.
 */
function httpError(statusCode: number, message: string): Error & { statusCode: number } {
  return Object.assign(new Error(message), { statusCode });
}

const BCRYPT_ROUNDS = 10;

// After this many consecutive failed logins, lock the account for a while
export const LOCK_THRESHOLD = 5;
export const LOCK_DURATION_MS = 15 * 60 * 1000;

/**
 * Security-relevant events the account owner is emailed about, so they notice
 * changes they didn't make. Sending must never block or fail the action.
 */
export type SecurityEvent =
  | { kind: 'password-changed' }
  | { kind: 'password-reset' }
  | { kind: 'password-set-by-admin' }
  | { kind: 'account-locked'; until: Date }
  | { kind: 'email-changed'; newEmail: string | null }
  | { kind: 'two-factor-enabled' }
  | { kind: 'two-factor-reset' }
  | { kind: 'recovery-code-used'; remaining: number }
  | { kind: 'recovery-codes-regenerated' };

export interface SecurityNotifier {
  notify(
    user: { email: string | null; name: string | null; username: string },
    event: SecurityEvent
  ): Promise<void>;
}

/** Audit events the service records itself (see server/utils/auth-audit.ts). */
export type UserAuditHook = (
  type: 'account.locked' | 'account.auto_disabled',
  record: { userId: number; username: string; details?: Record<string, unknown> }
) => void;

export interface UserServiceOptions {
  notifier?: SecurityNotifier;
  // Rejects passwords known from breaches; skipped in unit tests
  checkPassword?: (password: string) => Promise<void>;
  audit?: UserAuditHook;
  // Disable accounts unused for this many days (0 = never)
  dormantAfterDays?: number;
}

const ADMIN_ROLE = 'admin';
const DAY_MS = 86_400_000;

/** When an account was last used: last login, admin re-enable, or creation. */
export function lastActivityAt(row: {
  last_login_at?: Date | null;
  reactivated_at?: Date | null;
  created_at: Date;
}): Date {
  const times = [row.last_login_at, row.reactivated_at, row.created_at]
    .filter((t): t is Date => t instanceof Date)
    .map((t) => t.getTime());
  return new Date(Math.max(...times));
}

/** Whether a row is locked right now (a temporary lock that has passed isn't). */
export function isLockedNow(
  row: { locked?: boolean | null; locked_until?: Date | null },
  now: Date = new Date()
): boolean {
  if (!row.locked) return false;
  return !row.locked_until || row.locked_until > now;
}

// Hash used to equalize timing when the username doesn't exist
let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  dummyHashPromise ??= bcrypt.hash('timing-equalization-dummy-password', BCRYPT_ROUNDS);
  return dummyHashPromise;
}

export class UserService {
  private userRepository: UserRepository;
  private notifier?: SecurityNotifier;
  private checkPassword: (password: string) => Promise<void>;
  private audit: UserAuditHook;
  private dormantAfterDays: number;

  constructor(userRepository: UserRepository, options: UserServiceOptions = {}) {
    this.userRepository = userRepository;
    this.notifier = options.notifier;
    this.checkPassword = options.checkPassword ?? (async () => {});
    this.audit = options.audit ?? (() => {});
    this.dormantAfterDays = options.dormantAfterDays ?? 0;
  }

  /** Whether an account has gone unused for longer than the dormancy limit. */
  isDormant(row: UserRow, now: Date = new Date()): boolean {
    if (this.dormantAfterDays <= 0) return false;
    return now.getTime() - lastActivityAt(row).getTime() > this.dormantAfterDays * DAY_MS;
  }

  /**
   * Disable a dormant account, unless it's the last active admin (disabling
   * that would leave nobody able to re-enable anyone). Returns whether it was
   * disabled.
   */
  private async disableIfDormant(row: UserRow, now: Date): Promise<boolean> {
    if (row.disabled || row.is_deleted || !this.isDormant(row, now)) return false;

    const roles = await this.userRepository.findRoles(row.id);
    if (
      roles.includes(ADMIN_ROLE) &&
      (await this.userRepository.countActiveWithRole(ADMIN_ROLE)) <= 1
    ) {
      return false;
    }

    await this.userRepository.updateAndRevokeSessions(row.id, { disabled: true });
    this.audit('account.auto_disabled', {
      userId: row.id,
      username: row.username,
      details: {
        lastActivityAt: lastActivityAt(row).toISOString(),
        dormantAfterDays: this.dormantAfterDays,
      },
    });
    return true;
  }

  /** Disable every account unused for longer than the dormancy limit. Returns their usernames. */
  async disableDormantAccounts(now: Date = new Date()): Promise<string[]> {
    if (this.dormantAfterDays <= 0) return [];
    const disabled: string[] = [];
    for (const row of await this.userRepository.findAll()) {
      if (await this.disableIfDormant(row, now)) disabled.push(row.username);
    }
    return disabled;
  }

  /** Email the account owner about a security event, without waiting or failing. */
  private notify(row: UserRow, event: SecurityEvent, toEmail: string | null = row.email): void {
    if (!this.notifier || !toEmail) return;
    void this.notifier
      .notify({ email: toEmail, name: row.name, username: row.username }, event)
      .catch(() => {});
  }

  /** Validate a new password (policy checks happen at the API layer). */
  private async hashNewPassword(password: string): Promise<string> {
    await this.checkPassword(password);
    return await bcrypt.hash(password, BCRYPT_ROUNDS);
  }

  // Map database row to domain model
  private mapToUser(row: UserRow): User {
    return {
      id: row.id.toString(),
      username: row.username,
      name: row.name ?? null,
      email: row.email ?? null,
      locked: isLockedNow(row),
      locked_until: row.locked && row.locked_until ? row.locked_until.toISOString() : null,
      disabled: row.disabled ?? false,
      failed_login_attempts: row.failed_login_attempts ?? 0,
      last_login_at: row.last_login_at ? row.last_login_at.toISOString() : null,
      is_deleted: row.is_deleted,
      created_at: row.created_at.toISOString(),
      updated_at: row.updated_at.toISOString(),
      must_change_password: row.must_change_password ?? false,
      two_factor_enabled: !!row.totp_enabled_at,
      roles: [],
    };
  }

  /**
   * Verify a username/password pair.
   *
   * Returns null for any failed attempt (unknown user or wrong password) so
   * callers respond identically and usernames can't be enumerated. A bcrypt
   * comparison runs even for unknown users so response timing doesn't leak
   * whether the account exists. Locked/disabled status is only revealed once
   * the correct password has been supplied.
   */
  async authenticateUser(
    username: string,
    password: string
  ): Promise<(User & { sessionVersion: number; twoFactorEnabled: boolean }) | null> {
    const userRow = await this.userRepository.findByUsername(username);

    if (!userRow) {
      await bcrypt.compare(password, await getDummyHash());
      return null;
    }

    const isValidPassword = await bcrypt.compare(password, userRow.password);
    const now = new Date();

    if (!isValidPassword) {
      await this.registerFailure(userRow, now);
      return null;
    }

    this.assertCanLogIn(userRow, now);

    // Accounts nobody has used in a long time are a quiet way in: disable them
    // when someone finally tries (the daily sweep normally gets there first).
    if (await this.disableIfDormant(userRow, now)) {
      throw httpError(
        403,
        `This account was disabled because it hasn't been used in over ${this.dormantAfterDays} days. Please contact an administrator.`
      );
    }

    const twoFactorEnabled = !!userRow.totp_enabled_at;

    // With two-factor on, the login isn't complete until the code is checked
    // (completeLogin): clearing failed attempts here would let someone who
    // knows the password re-enter it to get unlimited guesses at the code.
    if (!twoFactorEnabled) {
      await this.completeLogin(userRow.id, now);
    }

    return {
      ...this.mapToUser(userRow),
      sessionVersion: userRow.session_version ?? 0,
      twoFactorEnabled,
    };
  }

  /**
   * Count a failed login attempt (wrong password or wrong two-factor code),
   * locking the account temporarily after LOCK_THRESHOLD in a row.
   */
  private async registerFailure(userRow: UserRow, now: Date): Promise<void> {
    // Don't count attempts against accounts that are locked or disabled
    if (isLockedNow(userRow, now) || userRow.disabled) return;

    // A temporary lock that has run out starts the count again
    const previous = userRow.locked ? 0 : (userRow.failed_login_attempts ?? 0);
    const attempts = previous + 1;

    if (attempts >= LOCK_THRESHOLD) {
      const until = new Date(now.getTime() + LOCK_DURATION_MS);
      await this.userRepository.update(userRow.id, {
        failed_login_attempts: attempts,
        locked: true,
        locked_until: until,
      });
      this.notify(userRow, { kind: 'account-locked', until });
      this.audit('account.locked', {
        userId: userRow.id,
        username: userRow.username,
        details: { until: until.toISOString() },
      });
    } else {
      await this.userRepository.update(userRow.id, {
        failed_login_attempts: attempts,
        ...(userRow.locked ? { locked: false, locked_until: null } : {}),
      });
    }
  }

  /** Throw a 403 if the account is locked or disabled. */
  private assertCanLogIn(userRow: UserRow, now: Date): void {
    if (isLockedNow(userRow, now)) {
      if (userRow.locked_until) {
        const minutes = Math.max(
          1,
          Math.ceil((userRow.locked_until.getTime() - now.getTime()) / 60_000)
        );
        throw httpError(
          403,
          `Account is temporarily locked after too many failed login attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}, or reset your password.`
        );
      }
      throw httpError(
        403,
        'Account is locked due to too many failed login attempts. Please contact an administrator.'
      );
    }

    if (userRow.disabled) {
      throw httpError(403, 'Account is disabled. Please contact an administrator.');
    }
  }

  /** A login succeeded: clear failed attempts (and any expired lock). */
  async completeLogin(userId: string | number, now: Date = new Date()): Promise<void> {
    await this.userRepository.update(userId, {
      failed_login_attempts: 0,
      locked: false,
      locked_until: null,
      last_login_at: now,
    });
  }

  /**
   * Second step of a two-factor login: check the account can still log in
   * (not locked, disabled or signed out everywhere since the password step)
   * and return its row.
   */
  async getForSecondFactor(
    userId: string | number,
    sessionVersion: number,
    now: Date = new Date()
  ): Promise<UserRow | null> {
    const row = await this.userRepository.findById(userId);
    if (!row || row.is_deleted || !row.totp_enabled_at) return null;
    if ((row.session_version ?? 0) !== sessionVersion) return null;
    this.assertCanLogIn(row, now);
    return row;
  }

  /** A wrong two-factor code counts like a wrong password. */
  async recordFailedSecondFactor(userRow: UserRow, now: Date = new Date()): Promise<boolean> {
    await this.registerFailure(userRow, now);
    const updated = await this.userRepository.findById(userRow.id);
    return !!updated && isLockedNow(updated, now);
  }

  async findUserByUsername(username: string): Promise<User | null> {
    const userRow = await this.userRepository.findByUsername(username);
    return userRow ? this.mapToUser(userRow) : null;
  }

  async findUserById(id: string): Promise<User | null> {
    const userRow = await this.userRepository.findById(id);
    return userRow ? this.mapToUser(userRow) : null;
  }

  /**
   * Create a user. `data.password` is the plain-text password; it is hashed
   * here (callers must not hash it first). Users created by an admin get a
   * temporary password and must choose their own at first login.
   */
  async createUser(data: NewUser, options: { mustChangePassword?: boolean } = {}): Promise<User> {
    const hashedPassword = await this.hashNewPassword(data.password);

    const userRow = await this.userRepository.insert({
      username: data.username,
      password: hashedPassword,
      name: data.name || null,
      email: data.email || null,
      must_change_password: options.mustChangePassword ?? false,
    });

    return this.mapToUser(userRow);
  }

  /**
   * A signed-in user changing their own password. Requires the current
   * password, signs out all other sessions, and returns the new session
   * version so the caller can keep the current session valid.
   */
  async changeOwnPassword(
    userId: string | number,
    currentPassword: string,
    newPassword: string
  ): Promise<number> {
    const row = await this.userRepository.findById(userId);
    if (!row) {
      throw httpError(404, 'User not found');
    }

    if (!(await bcrypt.compare(currentPassword, row.password))) {
      throw httpError(400, 'Current password is incorrect');
    }

    if (await bcrypt.compare(newPassword, row.password)) {
      throw httpError(400, 'New password must be different from your current password');
    }

    const updated = await this.userRepository.updateAndRevokeSessions(row.id, {
      password: await this.hashNewPassword(newPassword),
      must_change_password: false,
      failed_login_attempts: 0,
    });

    this.notify(row, { kind: 'password-changed' });
    return updated.session_version;
  }

  /**
   * Set a password without knowing the old one: an admin resetting another
   * user's password (who must then change it at next login), or a completed
   * "forgot password" reset (who chose it themselves). Signs the user out
   * everywhere and clears any lockout.
   */
  async setPassword(
    userId: string | number,
    newPassword: string,
    options: { mustChangePassword: boolean }
  ): Promise<void> {
    const row = await this.userRepository.updateAndRevokeSessions(userId, {
      password: await this.hashNewPassword(newPassword),
      must_change_password: options.mustChangePassword,
      failed_login_attempts: 0,
      locked: false,
      locked_until: null,
    });

    // mustChangePassword: an admin set a temporary password; otherwise the
    // user reset it themselves through a reset link
    this.notify(row, {
      kind: options.mustChangePassword ? 'password-set-by-admin' : 'password-reset',
    });
  }

  /** Disable or enable a user. Disabling signs them out everywhere. */
  async setDisabled(userId: string | number, disabled: boolean): Promise<void> {
    if (disabled) {
      await this.userRepository.updateAndRevokeSessions(userId, { disabled: true });
    } else {
      // Restart the inactivity clock so the account isn't disabled again at once
      await this.userRepository.update(userId, { disabled: false, reactivated_at: new Date() });
    }
  }

  async getRoles(userId: string | number): Promise<string[]> {
    return await this.userRepository.findRoles(userId);
  }

  async countActiveWithRole(role: string): Promise<number> {
    return await this.userRepository.countActiveWithRole(role);
  }

  /** Replace a user's roles. Signs them out so the new roles take effect. */
  async setRoles(userId: string | number, roles: string[]): Promise<void> {
    await this.userRepository.setRoles(userId, roles);
  }

  async getAllUsers(): Promise<User[]> {
    const userRows = await this.userRepository.findAll();
    const users = userRows.map((row) => this.mapToUser(row));

    // Attach each user's roles in a single query
    const roleRows = await this.userRepository.findRolesForUsers(userRows.map((r) => r.id));
    const rolesByUserId = new Map<number, string[]>();
    for (const { user_id, role } of roleRows) {
      const list = rolesByUserId.get(user_id) ?? [];
      list.push(role);
      rolesByUserId.set(user_id, list);
    }
    users.forEach((user, i) => {
      user.roles = rolesByUserId.get(userRows[i].id) ?? [];
    });

    return users;
  }

  async updateUser(id: string, data: Partial<UserRow>): Promise<void> {
    const before = await this.userRepository.findById(id);
    const after = await this.userRepository.update(id, data);

    // Tell both the old and the new address when the email changes, so a
    // hijacked account can't quietly be pointed at someone else's mailbox.
    const oldEmail = before?.email ?? null;
    const newEmail = after.email ?? null;
    if (before && (oldEmail ?? '').toLowerCase() !== (newEmail ?? '').toLowerCase()) {
      this.notify(after, { kind: 'email-changed', newEmail }, oldEmail);
      this.notify(after, { kind: 'email-changed', newEmail }, newEmail);
    }
  }

  /** Check a user's current password (for re-authenticating sensitive changes). */
  async verifyPassword(userId: string | number, password: string): Promise<boolean> {
    const row = await this.userRepository.findById(userId);
    return !!row && (await bcrypt.compare(password, row.password));
  }

  /** Admin: clear a lockout. */
  async unlock(userId: string | number): Promise<void> {
    await this.userRepository.update(userId, {
      locked: false,
      locked_until: null,
      failed_login_attempts: 0,
    });
  }
}
