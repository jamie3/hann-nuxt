interface LoginCredentials {
  username: string;
  password: string;
  turnstileToken: string;
}

interface AuthResponse {
  success: boolean;
  message?: string;
  // Password accepted; the code from the authenticator app is needed next
  twoFactorRequired?: boolean;
  mustChangePassword?: boolean;
  // Present for users without two-factor: offer (or require) setting it up
  twoFactorSetup?: { required: boolean; deadline: string | null };
  // Present when a recovery code was used to log in
  recoveryCodesRemaining?: number;
}

/** Only follow same-site paths after login (no open redirects). */
function safeRedirect(path: string | undefined): string {
  return path && path.startsWith('/') && !path.startsWith('//') ? path : '/';
}

export const useAuth = () => {
  const loading = ref(false);
  const error = ref<string | null>(null);

  const login = async (credentials: LoginCredentials) => {
    loading.value = true;
    error.value = null;

    try {
      const response = await $fetch<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: credentials,
      });

      return { success: true as const, response };
    } catch (err: any) {
      error.value = err.data?.message || 'Login failed. Please try again.';
      return { success: false as const, error: error.value };
    } finally {
      loading.value = false;
    }
  };

  const logout = async () => {
    loading.value = true;
    error.value = null;

    try {
      // Clears the session cookie (DELETE /api/_auth/session) and the
      // client-side session state.
      const { clear } = useUserSession();
      await clear();

      return { success: true };
    } catch (err: any) {
      error.value = err.data?.message || 'An error occurred during logout. Please try again.';
      return { success: false, error: error.value };
    } finally {
      loading.value = false;
    }
  };

  const callAuthApi = async (url: string, body: Record<string, unknown>) => {
    loading.value = true;
    error.value = null;

    try {
      const data = await $fetch<AuthResponse>(url, { method: 'POST', body });
      return { success: true, message: data?.message };
    } catch (err: any) {
      error.value = err.data?.message || 'Something went wrong. Please try again.';
      return { success: false, error: error.value };
    } finally {
      loading.value = false;
    }
  };

  /** Change the signed-in user's own password. */
  const changePassword = async (currentPassword: string, newPassword: string) => {
    const result = await callAuthApi('/api/auth/change-password', {
      currentPassword,
      newPassword,
    });
    if (result.success) {
      // Pick up the cleared must-change-password flag
      await useUserSession().fetch();
    }
    return result;
  };

  /** Email a password reset link. */
  const requestPasswordReset = (email: string, turnstileToken: string) =>
    callAuthApi('/api/auth/forgot-password', { email, turnstileToken });

  /** Check that a reset link's token is still usable. */
  const checkResetToken = (token: string) => callAuthApi('/api/auth/reset-password', { token });

  /** Set a new password using a reset link's token. */
  const resetPassword = (token: string, newPassword: string) =>
    callAuthApi('/api/auth/reset-password', { token, newPassword });

  /** After a complete login: load the session and go where the user should go next. */
  const finishLogin = async (response: AuthResponse, redirectTo?: string) => {
    await useUserSession().fetch();
    const target = safeRedirect(redirectTo);

    if (response.recoveryCodesRemaining !== undefined) {
      // Logged in with a recovery code: point them at making new ones
      await navigateTo({
        path: '/profile',
        query: { recoveryCodesRemaining: String(response.recoveryCodesRemaining) },
      });
    } else if (response.twoFactorSetup && !response.mustChangePassword) {
      await navigateTo({ path: '/two-factor/setup', query: { redirect: target } });
    } else {
      // The route middleware sends users with a temporary password to change it
      await navigateTo(target);
    }
  };

  /**
   * Log in with username and password. Returns twoFactorRequired when the
   * user must now enter a code (see verifyLoginCode).
   */
  const performLogin = async (credentials: LoginCredentials, redirectTo?: string) => {
    const result = await login(credentials);
    if (!result.success) return result;

    if (result.response.twoFactorRequired) {
      return { success: true, twoFactorRequired: true };
    }
    await finishLogin(result.response, redirectTo);
    return { success: true, twoFactorRequired: false };
  };

  /** Second login step: a code from the authenticator app, or a recovery code. */
  const verifyLoginCode = async (code: string, redirectTo?: string) => {
    loading.value = true;
    error.value = null;
    try {
      const response = await $fetch<AuthResponse>('/api/auth/login/verify', {
        method: 'POST',
        body: { code },
      });
      await finishLogin(response, redirectTo);
      return { success: true, restart: false };
    } catch (err: any) {
      error.value = err.data?.message || 'Login failed. Please try again.';
      // Timed out or locked: back to the password step
      const restart = err.data?.data?.code === 'LOGIN_CHALLENGE_EXPIRED' || err.statusCode === 403;
      return { success: false, restart };
    } finally {
      loading.value = false;
    }
  };

  const performLogout = async () => {
    const result = await logout();

    if (result.success) {
      // Redirect to login page after a short delay
      setTimeout(() => {
        navigateTo('/login');
      }, 1500);
    }

    return result;
  };

  return {
    loading: readonly(loading),
    error: readonly(error),
    login,
    logout,
    changePassword,
    requestPasswordReset,
    checkResetToken,
    resetPassword,
    performLogin,
    verifyLoginCode,
    performLogout,
  };
};
