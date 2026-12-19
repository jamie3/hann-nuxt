/**
 * Events in the account audit log (server/utils/auth-audit.ts), with the
 * labels the admin audit page shows. Shared by server and client.
 */
export const AUTH_AUDIT_EVENTS = {
  'login.success': 'Logged in',
  'login.failure': 'Failed login (wrong username or password)',
  'login.blocked': 'Login refused (locked, disabled or inactive account)',
  'login.second_factor_failure': 'Wrong two-factor code',
  logout: 'Logged out',
  'session.expired': 'Session expired',
  'session.revoked': 'Session ended (signed out everywhere)',
  'account.locked': 'Account locked after failed logins',
  'account.unlocked': 'Account unlocked by admin',
  'account.auto_disabled': 'Account disabled for inactivity',
  'password.changed': 'Changed own password',
  'password.reset_requested': 'Password reset requested',
  'password.reset': 'Password reset with emailed link',
  'password.set_by_admin': 'Temporary password set by admin',
  'user.created': 'User created',
  'user.updated': 'User details changed',
  'user.disabled': 'User disabled',
  'user.enabled': 'User enabled',
  'user.roles_changed': 'Roles changed',
  'two_factor.enabled': 'Two-factor turned on',
  'two_factor.reset': 'Two-factor reset by admin',
  'two_factor.recovery_code_used': 'Logged in with a recovery code',
  'two_factor.recovery_codes_regenerated': 'New recovery codes created',
  'access_review.exported': 'Access review exported',
} as const;

export type AuthAuditEvent = keyof typeof AUTH_AUDIT_EVENTS;
