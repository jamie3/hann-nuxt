import type { User } from '~/server/types/user-types';

interface UsersResponse {
  success: boolean;
  users: User[];
}

export const useUsers = () => {
  const users = ref<User[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);

  const getUsers = async () => {
    loading.value = true;
    error.value = null;

    try {
      const response = await $fetch<UsersResponse>('/api/users');

      if (response && response.users) {
        users.value = response.users;
      }
    } catch (err: any) {
      error.value = err.message || 'An error occurred';
      users.value = [];
    } finally {
      loading.value = false;
    }
  };

  const setRoles = async (userId: string, roles: string[]) => {
    await $fetch(`/api/users/${userId}/roles`, { method: 'PUT', body: { roles } });
  };

  const toggleDisabled = async (userId: string) => {
    await $fetch(`/api/users/${userId}/toggle-disabled`, { method: 'POST' });
  };

  /** Admin: turn off a user's two-factor (lost phone); they set it up again at next login. */
  const resetTwoFactor = async (userId: string) => {
    await $fetch(`/api/users/${userId}/reset-2fa`, { method: 'POST' });
  };

  return {
    users: readonly(users),
    loading: readonly(loading),
    error: readonly(error),
    getUsers,
    setRoles,
    toggleDisabled,
    resetTwoFactor,
  };
};
