/**
 * What the signed-in user's roles allow, for showing or hiding features. The
 * server checks roles on every request; this only avoids offering actions
 * that would be refused.
 */
export const usePermissions = () => {
  const { user } = useUserSession();
  const roles = computed<string[]>(() => (user.value?.roles as string[] | undefined) ?? []);

  return {
    // Manage users, delete and merge records
    isAdmin: computed(() => roles.value.includes('admin')),
    // Stored credit cards and payment links
    canBilling: computed(() => roles.value.includes('billing')),
  };
};
