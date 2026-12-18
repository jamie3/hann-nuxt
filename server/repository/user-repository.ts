import { BaseRepository } from './base-repository';
import type { DB } from '../types/database-types';
import { sql, type Selectable, type Insertable, type Updateable } from 'kysely';

export interface UserRow extends Selectable<DB['user']> {}
export interface UserInsert extends Insertable<DB['user']> {}
export interface UserUpdate extends Updateable<DB['user']> {}

export class UserRepository extends BaseRepository<DB, 'user', UserRow, UserInsert, UserUpdate> {
  constructor(db: any) {
    super(db, 'user');
  }

  async findByUsername(username: string): Promise<UserRow | undefined> {
    return await this.db
      .selectFrom('user')
      .selectAll()
      .where('username', '=', username)
      .where('is_deleted', '=', false)
      .executeTakeFirst();
  }

  async updateLastLogin(userId: string): Promise<void> {
    await this.db
      .updateTable('user')
      .set({ last_login_at: new Date() })
      .where('id', '=', userId)
      .execute();
  }

  async findAll(): Promise<UserRow[]> {
    return await this.db
      .selectFrom('user')
      .selectAll()
      .where('is_deleted', '=', false)
      .orderBy('created_at', 'desc')
      .execute();
  }

  async findRolesForUsers(userIds: number[]): Promise<{ user_id: number; role: string }[]> {
    if (userIds.length === 0) return [];
    return await this.db
      .selectFrom('user_role')
      .select(['user_id', 'role'])
      .where('user_id', 'in', userIds)
      .execute();
  }

  /**
   * Apply an update and increment session_version in the same statement, which
   * invalidates every existing session for the user.
   */
  async updateAndRevokeSessions(id: string | number, data: UserUpdate = {}): Promise<UserRow> {
    return await this.db
      .updateTable('user')
      .set({
        ...data,
        session_version: sql<number>`session_version + 1`,
        updated_at: new Date(),
      })
      .where('id', '=', Number(id))
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  async findRoles(userId: string | number): Promise<string[]> {
    const rows = await this.db
      .selectFrom('user_role')
      .select('role')
      .where('user_id', '=', Number(userId))
      .execute();
    return rows.map((r: { role: string }) => r.role);
  }

  /** Active (not deleted or disabled) users holding a role. */
  async countActiveWithRole(role: string): Promise<number> {
    const row = await this.db
      .selectFrom('user_role')
      .innerJoin('user', 'user.id', 'user_role.user_id')
      .select((eb: any) => eb.fn.countAll().as('count'))
      .where('user_role.role', '=', role)
      .where('user.is_deleted', '=', false)
      .where('user.disabled', '=', false)
      .executeTakeFirst();
    return Number(row?.count ?? 0);
  }

  /** Replace a user's roles and sign them out everywhere, atomically. */
  async setRoles(userId: string | number, roles: string[]): Promise<void> {
    const id = Number(userId);
    await this.db.transaction().execute(async (trx: any) => {
      await trx.deleteFrom('user_role').where('user_id', '=', id).execute();
      if (roles.length > 0) {
        await trx
          .insertInto('user_role')
          .values(roles.map((role) => ({ user_id: id, role })))
          .execute();
      }
      await trx
        .updateTable('user')
        .set({ session_version: sql<number>`session_version + 1`, updated_at: new Date() })
        .where('id', '=', id)
        .execute();
    });
  }

  async findActiveByEmail(email: string): Promise<UserRow[]> {
    return await this.db
      .selectFrom('user')
      .selectAll()
      .where(sql<boolean>`lower(email) = lower(${email})`)
      .where('is_deleted', '=', false)
      .where('disabled', '=', false)
      .execute();
  }
}
