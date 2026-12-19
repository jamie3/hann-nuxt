/**
 * Roles an admin can grant from Settings. The server only accepts roles listed
 * here; add an entry to introduce a new role, then gate features on it with
 * requireRole (server) and the session's roles (client).
 */
export const ASSIGNABLE_ROLES = [
  {
    value: 'admin',
    label: 'Admin',
    description: 'Manage users and roles, delete and merge records, edit email templates',
  },
  {
    value: 'billing',
    label: 'Billing',
    description: 'View and manage stored credit cards; send payment links',
  },
] as const;

export type Role = (typeof ASSIGNABLE_ROLES)[number]['value'];

export const ROLE_VALUES = ASSIGNABLE_ROLES.map((r) => r.value) as [Role, ...Role[]];
