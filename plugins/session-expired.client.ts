/**
 * When the server ends a session (idle or maximum-age timeout, revoked
 * session), API calls return 401. Send the user to the login page instead of
 * leaving them on a page whose requests all fail.
 */
export default defineNuxtPlugin(() => {
  const originalFetch = globalThis.$fetch;
  let redirecting = false;

  globalThis.$fetch = originalFetch.create({
    async onResponseError({ request, response }) {
      if (response.status !== 401 || redirecting) return;

      const url = typeof request === 'string' ? request : request.url;
      // Wrong password at login, or the session endpoint itself: not an expiry
      if (url.includes('/api/auth/') || url.includes('/api/_auth/')) return;

      redirecting = true;
      const { clear } = useUserSession();
      await clear().catch(() => {});
      const route = useRoute();
      await navigateTo({
        path: '/login',
        query: { redirect: route.fullPath, expired: '1' },
      });
      redirecting = false;
    },
  }) as typeof $fetch;
});
