export default defineNuxtRouteMiddleware((to) => {
  const { loggedIn, user } = useUserSession();

  // Public routes that don't require authentication
  const publicRoutes = [
    '/login',
    '/logout',
    '/forgot-password',
    '/reset-password',
    '/referral/self',
    '/referral/professional',
    '/referral/success',
    '/health',
  ];

  // Prefix-based public routes (dynamic segments)
  const publicPrefixes = ['/billing/'];

  // Pages only admins can use. The server enforces this on every API call;
  // this just keeps other users from landing on a page that can't load.
  const adminPrefixes = ['/settings', '/email-templates'];

  // Check if the current route is public
  const isPublicRoute =
    publicRoutes.includes(to.path) || publicPrefixes.some((prefix) => to.path.startsWith(prefix));

  // If user is not logged in and trying to access a protected route
  if (!loggedIn.value && !isPublicRoute && to.path !== '/change-password') {
    // Save the original URL to redirect back after login
    return navigateTo({
      path: '/login',
      query: { redirect: to.fullPath },
    });
  }

  if (!loggedIn.value) {
    return to.path === '/change-password' ? navigateTo('/login') : undefined;
  }

  // Users given a temporary password must choose their own first
  if (user.value?.mustChangePassword && to.path !== '/change-password' && to.path !== '/logout') {
    return navigateTo({ path: '/change-password', query: { redirect: to.fullPath } });
  }

  // Past the deadline to set up two-factor: nothing else until it's done
  if (
    user.value?.twoFactorSetupRequired &&
    to.path !== '/two-factor/setup' &&
    to.path !== '/logout'
  ) {
    return navigateTo({ path: '/two-factor/setup', query: { redirect: to.fullPath } });
  }

  // If user is logged in and trying to access login page, redirect to home
  if (to.path === '/login') {
    return navigateTo('/');
  }

  const isAdmin = user.value?.roles?.includes('admin') ?? false;
  if (!isAdmin && adminPrefixes.some((prefix) => to.path.startsWith(prefix))) {
    return navigateTo('/');
  }
});
