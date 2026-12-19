// Never include the password hash here: User objects are returned to clients.
export interface User {
  id: string;
  username: string;
  name: string | null;
  email: string | null;
  locked: boolean;
  disabled: boolean;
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
