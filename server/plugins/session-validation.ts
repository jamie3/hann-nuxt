import { checkSession, endInvalidSession } from '../utils/session-auth';

/**
 * Validate the session whenever the app loads it (GET /api/_auth/session,
 * which also runs during SSR). A revoked session is cleared so the app treats
 * the user as signed out, and the must-change-password flag is refreshed from
 * the database so the client can route to the change-password page.
 */
export default defineNitroPlugin(() => {
  sessionHooks.hook('fetch', async (session, event) => {
    const check = await checkSession(event);

    if (check.status !== 'ok') {
      await endInvalidSession(event, check);
      throw createError({ statusCode: 401, message: 'Session expired' });
    }

    if (session.user) {
      const user = session.user as {
        mustChangePassword?: boolean;
        twoFactorSetupRequired?: boolean;
      };
      user.mustChangePassword = check.user.mustChangePassword;
      user.twoFactorSetupRequired = check.user.twoFactorSetupRequired;
    }
  });
});
