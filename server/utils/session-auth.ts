import type { H3Event } from 'h3';
import { useDB } from './db';
import { recordAuthEvent } from './auth-audit';

/**
 * Sessions are sealed cookies, so on their own they stay valid until they
 * expire even if the user is disabled or changes their password. Each session
 * therefore carries the user's session_version from login time, and every API
 * request checks it against the database.
 *
 * Sessions also expire on the server, whatever the browser does:
 * - after `sessionIdleMinutes` without an API request (idle timeout), and
 * - `sessionMaxAgeHours` after login, however active (absolute timeout).
 */

export interface AuthState {
  id: number;
  mustChangePassword: boolean;
  // Past the deadline to set up two-factor authentication without having done so
  twoFactorSetupRequired: boolean;
}

export type SessionCheck =
  | { status: 'anonymous' }
  | { status: 'revoked' }
  | { status: 'expired'; reason: 'idle' | 'max-age' }
  | { status: 'ok'; user: AuthState; touch: boolean };

export interface SessionLimits {
  idleMs: number;
  maxAgeMs: number;
}

interface SessionLike {
  user?: { id?: string | number } | null;
  loggedInAt?: number;
  secure?: { sessionVersion?: number; lastSeenAt?: number } | null;
}

interface AuthRow {
  id: number;
  disabled: boolean;
  is_deleted: boolean;
  session_version: number;
  must_change_password: boolean;
  totp_enabled_at: Date | null;
  two_factor_deadline: Date | null;
}

// Don't rewrite the cookie on every request: refresh lastSeenAt at most once
// a minute, and at least ten times per idle period, so activity is never
// missed by more than a tenth of the timeout.
const MAX_TOUCH_INTERVAL_MS = 60_000;

/** Decide whether a session is still valid, given the user's current row. */
export function evaluateSession(
  session: SessionLike | null | undefined,
  row: AuthRow | undefined,
  now: number,
  limits: SessionLimits
): SessionCheck {
  if (!session?.user) return { status: 'anonymous' };
  if (!row || row.is_deleted || row.disabled) return { status: 'revoked' };

  // Sessions issued before session_version existed have no version: treat
  // them as revoked so everyone signs in again once after this change.
  const version = session.secure?.sessionVersion;
  if (typeof version !== 'number' || version !== row.session_version) {
    return { status: 'revoked' };
  }

  const loggedInAt = session.loggedInAt;
  if (typeof loggedInAt !== 'number' || now - loggedInAt > limits.maxAgeMs) {
    return { status: 'expired', reason: 'max-age' };
  }

  const lastSeenAt = session.secure?.lastSeenAt ?? loggedInAt;
  if (now - lastSeenAt > limits.idleMs) {
    return { status: 'expired', reason: 'idle' };
  }

  return {
    status: 'ok',
    user: {
      id: row.id,
      mustChangePassword: row.must_change_password,
      twoFactorSetupRequired:
        !row.totp_enabled_at &&
        !!row.two_factor_deadline &&
        row.two_factor_deadline.getTime() <= now,
    },
    touch: now - lastSeenAt > Math.min(MAX_TOUCH_INTERVAL_MS, limits.idleMs / 10),
  };
}

function positiveNumber(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Session limits from runtime config (see nuxt.config.ts). */
export function getSessionLimits(event: H3Event): SessionLimits {
  const config = useRuntimeConfig(event);
  const idleMinutes = positiveNumber(config.public.sessionIdleMinutes, 60);
  const maxAgeHours = positiveNumber(config.sessionMaxAgeHours, 12);
  return { idleMs: idleMinutes * 60_000, maxAgeMs: maxAgeHours * 3_600_000 };
}

/**
 * Check the current request's session against the database. The result is
 * cached on the event so repeated calls in one request cost one query. A
 * valid session has its last-activity time refreshed (at most once a minute).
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
          .select([
            'id',
            'disabled',
            'is_deleted',
            'session_version',
            'must_change_password',
            'totp_enabled_at',
            'two_factor_deadline',
          ])
          .where('id', '=', id)
          .executeTakeFirst()
      : undefined;
    const now = Date.now();
    result = evaluateSession(session, row, now, getSessionLimits(event));

    if (result.status === 'ok' && result.touch) {
      await setUserSession(event, {
        secure: { sessionVersion: session.secure!.sessionVersion!, lastSeenAt: now },
      });
    }
  }

  event.context.sessionCheck = result;
  return result;
}

/**
 * Clear a session that failed the check, recording why it ended (expired or
 * revoked). Anonymous requests have nothing to record.
 */
export async function endInvalidSession(event: H3Event, check: SessionCheck): Promise<void> {
  if (check.status === 'expired' || check.status === 'revoked') {
    const session = (await getUserSession(event)) as {
      user?: { id?: string | number; username?: string };
    };
    recordAuthEvent(event, check.status === 'expired' ? 'session.expired' : 'session.revoked', {
      userId: session.user?.id,
      username: session.user?.username,
      details: check.status === 'expired' ? { reason: check.reason } : undefined,
    });
  }
  await clearUserSession(event);
}
