// Never include the password hash here: User objects are returned to clients.
export interface User {
  id: string;
  username: string;
  name: string | null;
  email: string | null;
  // Currently locked out (a temporary lock that has passed counts as unlocked)
  locked: boolean;
  // When a temporary lock ends; null for a lock that needs an admin to clear
  locked_until: string | null;
  disabled: boolean;
  two_factor_enabled: boolean;
  failed_login_attempts: number;
  last_login_at: string | null;
  is_deleted: boolean;
  created_at: string;
  updated_at: string;
  must_change_password: boolean;
  roles: string[];
}

export interface NewUser {
  username: string;
  password: string;
  name?: string;
  email?: string;
}

export interface UpdateUser {
  username?: string;
  password?: string;
  name?: string | null;
  email?: string | null;
  locked?: boolean;
  disabled?: boolean;
  failed_login_attempts?: number;
  last_login_at?: string | null;
}
