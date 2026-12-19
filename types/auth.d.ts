// Session shape for nuxt-auth-utils. `user` is sent to the browser;
// `secure` stays server-side.
declare module '#auth-utils' {
  interface User {
    id: string;
    username: string;
    name: string | null;
    roles: string[];
    mustChangePassword?: boolean;
  }

  interface SecureSessionData {
    // Must match user.session_version for the session to be valid
    sessionVersion: number;
    // Last API activity (ms since epoch), for the server-side idle timeout
    lastSeenAt?: number;
  }
}

export {};
