import crypto from 'crypto';
import type { PasswordResetTokenRepository } from '../repository/password-reset-token-repository';
import type { UserRepository } from '../repository/user-repository';
import type { UserService } from './user-service';
import { logger } from '../lib/logger';

export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

export interface ResetEmailSender {
  sendPasswordReset(params: {
    to: string;
    name: string | null;
    username: string;
    resetUrl: string;
    expiresAt: Date;
  }): Promise<void>;
}

export function hashResetToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export class PasswordResetService {
  constructor(
    private tokens: PasswordResetTokenRepository,
    private users: UserRepository,
    private userService: UserService,
    private mailer: ResetEmailSender
  ) {}

  /**
   * Email a reset link to every active user with this address. Says nothing
   * about whether the address matched; callers must respond identically
   * either way.
   */
  async requestReset(email: string, baseUrl: string, requestedIp: string | null): Promise<void> {
    const users = await this.users.findActiveByEmail(email);

    for (const user of users) {
      if (!user.email) continue;

      // Only the newest link works
      await this.tokens.invalidateForUser(user.id);

      const token = crypto.randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
      await this.tokens.create({
        user_id: user.id,
        token_hash: hashResetToken(token),
        expires_at: expiresAt,
        requested_ip: requestedIp,
      });

      const resetUrl = `${baseUrl.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(token)}`;
      await this.mailer.sendPasswordReset({
        to: user.email,
        name: user.name,
        username: user.username,
        resetUrl,
        expiresAt,
      });

      logger.info('Password reset requested', { userId: user.id, ip: requestedIp });
    }
  }

  async isTokenValid(token: string): Promise<boolean> {
    return await this.tokens.isValid(hashResetToken(token));
  }

  /** Use a token to set a new password. Returns false if the token is invalid. */
  /** Set a new password with a reset token. Returns the user, or null if the token is no good. */
  async resetPassword(
    token: string,
    newPassword: string
  ): Promise<{ id: number; username: string } | null> {
    const row = await this.tokens.claim(hashResetToken(token));
    if (!row) return null;

    const user = await this.users.findById(row.user_id);
    if (!user || user.disabled) return null;

    await this.userService.setPassword(user.id, newPassword, { mustChangePassword: false });
    await this.tokens.invalidateForUser(user.id);

    logger.info('Password reset completed', { userId: user.id });
    return { id: user.id, username: user.username };
  }
}
