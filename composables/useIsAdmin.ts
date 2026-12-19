/**
 * Returns a reactive boolean indicating whether the current session user
 * has the 'admin' role. See usePermissions for the other roles.
 */
export const useIsAdmin = () => {
  const { isAdmin } = usePermissions();
  return { isAdmin };
};
