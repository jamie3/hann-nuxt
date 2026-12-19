import { createHash, randomInt } from 'crypto';
import bcrypt from 'bcrypt';
import { renderSVG } from 'uqr';
import type { TwoFactorRepository } from '../repository/two-factor-repository';
import type { SecurityEvent, SecurityNotifier } from './user-service';
import { generateTotpSecret, totpUri, verifyTotp } from '../utils/totp';

const ISSUER = 'Hann Psychological Services';
const RECOVERY_CODE_COUNT = 10;
// Unambiguous characters (no 0/O, 1/I/L); 10 characters ≈ 50 bits each
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function httpError(statusCode: number, message: string): Error & { statusCode: number } {
  return Object.assign(new Error(message), { statusCode });
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(code: string): string {
  return createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex');
}

/** New recovery codes, formatted XXXXX-XXXXX. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    let code = '';
    for (let i = 0; i < 10; i++) code += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
    return `${code.slice(0, 5)}-${code.slice(5)}`;
  });
}

/** Whether a user without two-factor is past their deadline to set it up. */
export function isTwoFactorSetupRequired(
  row: { totp_enabled_at: Date | null; two_factor_deadline: Date | null },
  now: Date = new Date()
): boolean {
  return !row.totp_enabled_at && !!row.two_factor_deadline && row.two_factor_deadline <= now;
}

export interface TwoFactorStatus {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesRemaining: number;
  // Users without two-factor must set it up by this time
  deadline: string | null;
  setupRequired: boolean;
}

export interface TwoFactorServiceOptions {
  encrypt: (text: string) => string;
  decrypt: (text: string) => string;
  notifier?: SecurityNotifier;
  // Days users have to set up two-factor after their first login without it
  graceDays?: number;
}

export type SecondFactorResult =
  | { ok: false }
  | { ok: true; method: 'totp' }
  | { ok: true; method: 'recovery'; recoveryCodesRemaining: number };

export class TwoFactorService {
  private graceDays: number;

  constructor(
    private repo: TwoFactorRepository,
    private options: TwoFactorServiceOptions
  ) {
    this.graceDays = options.graceDays ?? 7;
  }

  private notify(
    user: { email: string | null; name: string | null; username: string },
    event: SecurityEvent
  ): void {
    if (!this.options.notifier || !user.email) return;
    void this.options.notifier.notify(user, event).catch(() => {});
  }

  private async state(userId: number) {
    const row = await this.repo.findState(userId);
    if (!row) throw httpError(404, 'User not found');
    return row;
  }

  async getStatus(userId: number, now: Date = new Date()): Promise<TwoFactorStatus> {
    const row = await this.state(userId);
    return {
      enabled: !!row.totp_enabled_at,
      enabledAt: row.totp_enabled_at?.toISOString() ?? null,
      recoveryCodesRemaining: row.totp_enabled_at
        ? await this.repo.countUnusedRecoveryCodes(userId)
        : 0,
      deadline: row.totp_enabled_at ? null : (row.two_factor_deadline?.toISOString() ?? null),
      setupRequired: isTwoFactorSetupRequired(row, now),
    };
  }

  /**
   * Start the setup clock for a user without two-factor: the first time this
   * runs (at login) they get `graceDays` to set it up.
   */
  async startGracePeriod(userId: number, now: Date = new Date()): Promise<void> {
    await this.repo.setDeadline(userId, new Date(now.getTime() + this.graceDays * 86_400_000));
  }

  /**
   * Begin setup: create a secret and return what the authenticator app needs.
   * Refused once two-factor is on: replacing it takes an admin reset, so a
   * stolen session can't move two-factor to someone else's phone.
   */
  async beginSetup(userId: number): Promise<{ secret: string; uri: string; qrSvg: string }> {
    const row = await this.state(userId);
    if (row.totp_enabled_at) {
      throw httpError(409, 'Two-factor authentication is already set up');
    }

    const secret = generateTotpSecret();
    if (!(await this.repo.setPendingSecret(userId, this.options.encrypt(secret)))) {
      throw httpError(409, 'Two-factor authentication is already set up');
    }

    const uri = totpUri(secret, row.username, ISSUER);
    return { secret, uri, qrSvg: renderSVG(uri, { border: 1 }) };
  }

  /** Finish setup with a code from the app. Returns the recovery codes (shown once). */
  async confirmSetup(userId: number, code: string, now: Date = new Date()): Promise<string[]> {
    const row = await this.state(userId);
    if (row.totp_enabled_at) {
      throw httpError(409, 'Two-factor authentication is already set up');
    }
    if (!row.totp_secret) {
      throw httpError(400, 'Start two-factor setup first');
    }

    const step = verifyTotp(this.options.decrypt(row.totp_secret), code, now.getTime());
    if (step === null) {
      throw httpError(
        400,
        "That code isn't right. Check that your phone's time is set automatically, and enter the current code."
      );
    }

    const codes = generateRecoveryCodes();
    if (!(await this.repo.enable(userId, step, codes.map(hashRecoveryCode)))) {
      throw httpError(409, 'Two-factor authentication is already set up');
    }

    this.notify(row, { kind: 'two-factor-enabled' });
    return codes;
  }

  /**
   * Check a login code: a 6-digit code from the app, or a recovery code.
   * Each works only once.
   */
  async verifyLoginCode(
    userId: number,
    code: string,
    now: Date = new Date()
  ): Promise<SecondFactorResult> {
    const row = await this.state(userId);
    if (!row.totp_enabled_at || !row.totp_secret) return { ok: false };

    const digits = code.replace(/\s/g, '');
    if (/^\d{6}$/.test(digits)) {
      const step = verifyTotp(
        this.options.decrypt(row.totp_secret),
        digits,
        now.getTime(),
        row.totp_last_step
      );
      if (step !== null && (await this.repo.claimStep(userId, step))) {
        return { ok: true, method: 'totp' };
      }
      return { ok: false };
    }

    const normalized = normalizeRecoveryCode(code);
    if (
      normalized.length === 10 &&
      (await this.repo.claimRecoveryCode(userId, hashRecoveryCode(normalized)))
    ) {
      const remaining = await this.repo.countUnusedRecoveryCodes(userId);
      this.notify(row, { kind: 'recovery-code-used', remaining });
      return { ok: true, method: 'recovery', recoveryCodesRemaining: remaining };
    }
    return { ok: false };
  }

  /** Replace the recovery codes (needs the user's password). Returns the new codes. */
  async regenerateRecoveryCodes(userId: number, password: string): Promise<string[]> {
    const row = await this.state(userId);
    if (!(await bcrypt.compare(password, row.password))) {
      throw httpError(400, 'Current password is incorrect');
    }
    if (!row.totp_enabled_at) {
      throw httpError(400, 'Two-factor authentication is not set up');
    }

    const codes = generateRecoveryCodes();
    await this.repo.replaceRecoveryCodes(userId, codes.map(hashRecoveryCode));
    this.notify(row, { kind: 'recovery-codes-regenerated' });
    return codes;
  }

  /**
   * Admin: turn a user's two-factor off (lost phone). They are signed out and
   * must set it up again at their next login.
   */
  async reset(userId: number): Promise<void> {
    const row = await this.state(userId);
    await this.repo.reset(userId);
    this.notify(row, { kind: 'two-factor-reset' });
  }
}
