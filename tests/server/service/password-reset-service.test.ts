import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  PasswordResetService,
  hashResetToken,
  RESET_TOKEN_TTL_MS,
} from '../../../server/service/password-reset-service';

function setup() {
  const tokens = {
    create: vi.fn(),
    invalidateForUser: vi.fn(),
    claim: vi.fn(),
    isValid: vi.fn(),
  };
  const users = { findActiveByEmail: vi.fn(), findById: vi.fn() };
  const userService = { setPassword: vi.fn() };
  const mailer = { sendPasswordReset: vi.fn() };
  const service = new PasswordResetService(
    tokens as any,
    users as any,
    userService as any,
    mailer as any
  );
  return { tokens, users, userService, mailer, service };
}

describe('PasswordResetService.requestReset', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it('does nothing for an unknown email', async () => {
    ctx.users.findActiveByEmail.mockResolvedValue([]);
    await ctx.service.requestReset('nobody@example.com', 'https://app', '1.2.3.4');
    expect(ctx.tokens.create).not.toHaveBeenCalled();
    expect(ctx.mailer.sendPasswordReset).not.toHaveBeenCalled();
  });

  it('stores only a hash of the token and emails the raw token', async () => {
    ctx.users.findActiveByEmail.mockResolvedValue([
      { id: 5, email: 'a@example.com', name: 'Alice', username: 'alice' },
    ]);
    const before = Date.now();
    await ctx.service.requestReset('a@example.com', 'https://app/', '1.2.3.4');

    expect(ctx.tokens.invalidateForUser).toHaveBeenCalledWith(5);
    const stored = ctx.tokens.create.mock.calls[0][0];
    const sent = ctx.mailer.sendPasswordReset.mock.calls[0][0];

    const url = new URL(sent.resetUrl);
    expect(url.origin + url.pathname).toBe('https://app/reset-password');
    const token = url.searchParams.get('token')!;
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(stored.token_hash).toBe(hashResetToken(token));
    expect(stored.token_hash).not.toContain(token);
    expect(stored.expires_at.getTime()).toBeGreaterThanOrEqual(before + RESET_TOKEN_TTL_MS);
    expect(sent.to).toBe('a@example.com');
  });
});

describe('PasswordResetService.resetPassword', () => {
  it('rejects a token that cannot be claimed', async () => {
    const ctx = setup();
    ctx.tokens.claim.mockResolvedValue(undefined);
    await expect(ctx.service.resetPassword('bad', 'new-password-123')).resolves.toBeNull();
    expect(ctx.userService.setPassword).not.toHaveBeenCalled();
  });

  it('does not reset a disabled user', async () => {
    const ctx = setup();
    ctx.tokens.claim.mockResolvedValue({ user_id: 5 });
    ctx.users.findById.mockResolvedValue({ id: 5, disabled: true });
    await expect(ctx.service.resetPassword('tok', 'new-password-123')).resolves.toBeNull();
    expect(ctx.userService.setPassword).not.toHaveBeenCalled();
  });

  it('sets the password and invalidates the user’s other tokens', async () => {
    const ctx = setup();
    ctx.tokens.claim.mockResolvedValue({ user_id: 5 });
    ctx.users.findById.mockResolvedValue({ id: 5, username: 'eve', disabled: false });
    await expect(ctx.service.resetPassword('tok', 'new-password-123')).resolves.toEqual({
      id: 5,
      username: 'eve',
    });
    expect(ctx.tokens.claim).toHaveBeenCalledWith(hashResetToken('tok'));
    expect(ctx.userService.setPassword).toHaveBeenCalledWith(5, 'new-password-123', {
      mustChangePassword: false,
    });
    expect(ctx.tokens.invalidateForUser).toHaveBeenCalledWith(5);
  });
});
