import type { H3Event } from 'h3';
import { useDB } from './db';

/**
 * Sessions are sealed cookies, so on their own they stay valid until they
 * expire even if the user is disabled or changes their password. Each session
 * therefore carries the user's session_version from login time, and every API
 * request checks it against the database.
 */

export interface AuthState {
  id: number;
  mustChangePassword: boolean;
}

export type SessionCheck =
  { status: 'anonymous' } | { status: 'revoked' } | { status: 'ok'; user: AuthState };

interface SessionLike {
  user?: { id?: string | number } | null;
  secure?: { sessionVersion?: number } | null;
}

/** Decide whether a session is still valid, given the user's current row. */
export function evaluateSession(
  session: SessionLike | null | undefined,
  row:
    | {
        id: number;
        disabled: boolean;
        is_deleted: boolean;
        session_version: number;
        must_change_password: boolean;
      }
    | undefined
): SessionCheck {
  if (!session?.user) return { status: 'anonymous' };
  if (!row || row.is_deleted || row.disabled) return { status: 'revoked' };

  // Sessions issued before session_version existed have no version: treat
  // them as revoked so everyone signs in again once after this change.
  const version = session.secure?.sessionVersion;
  if (typeof version !== 'number' || version !== row.session_version) {
    return { status: 'revoked' };
  }

  return {
    status: 'ok',
    user: { id: row.id, mustChangePassword: row.must_change_password },
  };
}

/**
 * Check the current request's session against the database. The result is
 * cached on the event so repeated calls in one request cost one query.
 */
export async function checkSession(event: H3Event): Promise<SessionCheck> {
  const cached = event.context.sessionCheck as SessionCheck | undefined;
  if (cached) return cached;

  const session = (await getUserSession(event)) as SessionLike;
  let result: SessionCheck;

  if (!session?.user) {
    result = { status: 'anonymous' };
  } else {
    const id = Number(session.user.id);
    const row = Number.isInteger(id)
      ? await useDB()
          .selectFrom('user')
          .select(['id', 'disabled', 'is_deleted', 'session_version', 'must_change_password'])
          .where('id', '=', id)
          .executeTakeFirst()
      : undefined;
    result = evaluateSession(session, row);
  }

  event.context.sessionCheck = result;
  return result;
}
