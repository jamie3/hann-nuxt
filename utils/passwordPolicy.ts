import { z } from 'zod';

/**
 * Password rules shared by the client forms and the server endpoints.
 *
 * bcrypt only uses the first 72 bytes of a password, so longer passwords are
 * rejected rather than silently truncated.
 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_BYTES = 72;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .refine(
    (value) => new TextEncoder().encode(value).length <= PASSWORD_MAX_BYTES,
    `Password must be at most ${PASSWORD_MAX_BYTES} bytes`
  );
