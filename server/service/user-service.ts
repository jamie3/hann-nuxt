import { UserRepository } from '../repository/user-repository';
import type { UserRow } from '../repository/user-repository';
import type { User, NewUser } from '../types/user-types';
import bcrypt from 'bcrypt';

/**
 * Error carrying an HTTP status; the API error handler passes 4xx messages
 * through to the client unchanged.
 */
function httpError(statusCode: number, message: string): Error & { statusCode: number } {
  return Object.assign(new Error(message), { statusCode });
}

// Hash used to equalize timing when the username doesn't exist
let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  dummyHashPromise ??= bcrypt.hash('timing-equalization-dummy-password', 10);
  return dummyHashPromise;
}

export class UserService {
  private userRepository: UserRepository;

  constructor(userRepository: UserRepository) {
    this.userRepository = userRepository;
  }

  // Map database row to domain model
  private mapToUser(row: UserRow): User {
    return {
      id: row.id.toString(),
      username: row.username,
      password: row.password,
      name: row.name ?? null,
      email: row.email ?? null,
      locked: row.locked ?? false,
      disabled: row.disabled ?? false,
      failed_login_attempts: row.failed_login_attempts ?? 0,
      last_login_at: row.last_login_at ? row.last_login_at.toISOString() : null,
      is_deleted: row.is_deleted,
      created_at: row.created_at.toISOString(),
      updated_at: row.updated_at.toISOString(),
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
  async authenticateUser(username: string, password: string): Promise<User | null> {
    const userRow = await this.userRepository.findByUsername(username);

    if (!userRow) {
      await bcrypt.compare(password, await getDummyHash());
      return null;
    }

    const isValidPassword = await bcrypt.compare(password, userRow.password);

    if (!isValidPassword) {
      // Don't keep counting against accounts that are already locked/disabled
      if (!userRow.locked && !userRow.disabled) {
        const newFailedAttempts = (userRow.failed_login_attempts ?? 0) + 1;
        await this.userRepository.update(userRow.id, {
          failed_login_attempts: newFailedAttempts,
          // Lock account after 5 consecutive failed attempts
          ...(newFailedAttempts >= 5 ? { locked: true } : {}),
        });
      }

      return null;
    }

    if (userRow.locked) {
      throw httpError(
        403,
        'Account is locked due to too many failed login attempts. Please contact an administrator.'
      );
    }

    if (userRow.disabled) {
      throw httpError(403, 'Account is disabled. Please contact an administrator.');
    }

    // Successful login - reset failed attempts and update last login
    await this.userRepository.update(userRow.id, {
      failed_login_attempts: 0,
      last_login_at: new Date(),
    });

    return this.mapToUser(userRow);
  }

  async findUserByUsername(username: string): Promise<User | null> {
    const userRow = await this.userRepository.findByUsername(username);
    return userRow ? this.mapToUser(userRow) : null;
  }

  async findUserById(id: string): Promise<User | null> {
    const userRow = await this.userRepository.findById(id);
    return userRow ? this.mapToUser(userRow) : null;
  }

  async createUser(data: NewUser): Promise<User> {
    const hashedPassword = await bcrypt.hash(data.password, 10);

    const userRow = await this.userRepository.insert({
      username: data.username,
      password: hashedPassword,
      name: data.name || null,
      email: data.email || null,
    });

    return this.mapToUser(userRow);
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
    await this.userRepository.update(id, data);
  }
}
