import { recordAuthEvent } from '../utils/auth-audit';

/** Method and path of the request, from an h3 event or nuxt's portable event. */
function requestLine(event: unknown): { method: string; path: string } {
  const node = (event as { node?: { req?: { method?: string; url?: string } } }).node?.req;
  if (node) return { method: node.method ?? '', path: (node.url ?? '').split('?')[0] ?? '' };
  const req = (event as { req?: { method?: string; url?: string } }).req;
  let path = '';
  try {
    path = new URL(req?.url ?? '', 'http://localhost').pathname;
  } catch {
    // leave empty
  }
  return { method: req?.method ?? '', path };
}

/**
 * Record logouts. Sessions are also cleared when they expire or are revoked;
 * those are recorded where they happen (endInvalidSession), so only count
 * the user's own logout requests here.
 */
export default defineNitroPlugin(() => {
  sessionHooks.hook('clear', (session, event) => {
    const { method, path } = requestLine(event);
    const isLogout =
      (method === 'DELETE' && path === '/api/_auth/session') || path === '/api/auth/logout';
    const user = (session as { user?: { id?: string | number; username?: string } }).user;
    if (isLogout && user?.id) {
      recordAuthEvent(event, 'logout', { userId: user.id, username: user.username });
    }
  });
});
