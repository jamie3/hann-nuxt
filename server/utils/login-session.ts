import type { H3Event } from 'h3';
import { defineEventHandler as defineNuxtHandler, useSession } from 'nuxt/server';
import { getUserService } from '../service';

/**
 * Logging in with two-factor takes two requests: the password, then the
 * code. Between them the user isn't logged in; a separate short-lived sealed
 * cookie remembers who passed the password step. It can't be forged (sealed
 * with a secret derived from NUXT_APP_SECRET), and replaying an old one gains
 * nothing: wrong codes count against the account itself (see
 * UserService.recordFailedSecondFactor), and it stops working when the
 * user's sessions are revoked.
 */

const CHALLENGE_COOKIE = 'hann-2fa';
const CHALLENGE_TTL_SECONDS = 5 * 60;

type LoginChallenge = {
  userId?: string;
  sessionVersion?: number;
  createdAt?: number;
};

// nuxt/server's session helpers take a portable event; this converts h3's.
const toPortableEvent = defineNuxtHandler((event: unknown) => event) as unknown as (
  event: H3Event
) => Parameters<typeof useSession>[0];

function challengeSession(event: H3Event) {
  return useSession<LoginChallenge>(toPortableEvent(event), {
    name: CHALLENGE_COOKIE,
    maxAge: CHALLENGE_TTL_SECONDS,
  });
}

export async function startLoginChallenge(
  event: H3Event,
  userId: string,
  sessionVersion: number
): Promise<void> {
  const session = await challengeSession(event);
  await session.update({ userId, sessionVersion, createdAt: Date.now() });
}

/** The pending login, if there is one and it hasn't expired. */
export async function getLoginChallenge(
  event: H3Event
): Promise<{ userId: string; sessionVersion: number } | null> {
  const { data } = await challengeSession(event);
  if (!data.userId || typeof data.sessionVersion !== 'number' || !data.createdAt) return null;
  if (Date.now() - data.createdAt > CHALLENGE_TTL_SECONDS * 1000) return null;
  return { userId: data.userId, sessionVersion: data.sessionVersion };
}

export async function clearLoginChallenge(event: H3Event): Promise<void> {
  await (await challengeSession(event)).clear();
}

/** Create the user's session once they have fully logged in. */
export async function startUserSession(
  event: H3Event,
  user: { id: string; username: string; name: string | null; must_change_password: boolean },
  sessionVersion: number
): Promise<string[]> {
  // Roles let the client hide admin-only features; the server checks them on every call
  const roles = await getUserService().getRoles(user.id);
  const now = Date.now();
  // sessionVersion is checked on every API request so the session can be
  // revoked (see server/utils/session-auth.ts).
  await replaceUserSession(event, {
    user: {
      id: user.id,
      username: user.username,
      name: user.name,
      roles,
      mustChangePassword: user.must_change_password,
    },
    secure: { sessionVersion, lastSeenAt: now },
    loggedInAt: now,
  });
  return roles;
}
