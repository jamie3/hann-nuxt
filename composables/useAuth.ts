interface LoginCredentials {
  username: string;
  password: string;
  turnstileToken: string;
}

interface AuthResponse {
  success: boolean;
  message?: string;
}

export const useAuth = () => {
  const loading = ref(false);
  const error = ref<string | null>(null);

  const login = async (credentials: LoginCredentials) => {
    loading.value = true;
    error.value = null;

    try {
      await $fetch<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: credentials,
      });

      return { success: true };
    } catch (err: any) {
      error.value = err.data?.message || 'Login failed. Please try again.';
      return { success: false, error: error.value };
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

  const performLogin = async (credentials: LoginCredentials, redirectTo?: string) => {
    const result = await login(credentials);

    if (result.success) {
      // Fetch the user session to update client-side state
      const { fetch: fetchSession } = useUserSession();
      await fetchSession();

      // Redirect to the original URL or dashboard after successful login
      await navigateTo(redirectTo || '/');
    }

    return result;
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
    performLogout,
  };
};
