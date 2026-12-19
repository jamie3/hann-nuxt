export interface TwoFactorStatus {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesRemaining: number;
  deadline: string | null;
  setupRequired: boolean;
}

/** The signed-in user's two-factor authentication (authenticator app). */
export const useTwoFactor = () => {
  const getStatus = () => $fetch<TwoFactorStatus>('/api/auth/2fa/status');

  /** Start setup: a new secret, as a QR code (SVG) and as text. */
  const beginSetup = () =>
    $fetch<{ secret: string; uri: string; qrSvg: string }>('/api/auth/2fa/setup', {
      method: 'POST',
    });

  /** Finish setup with a code from the app. Returns the recovery codes. */
  const enable = async (code: string) => {
    const result = await $fetch<{ success: boolean; recoveryCodes: string[] }>(
      '/api/auth/2fa/enable',
      { method: 'POST', body: { code } }
    );
    await useUserSession().fetch();
    return result.recoveryCodes;
  };

  /** Replace the recovery codes; needs the current password. */
  const regenerateRecoveryCodes = async (currentPassword: string) => {
    const result = await $fetch<{ success: boolean; recoveryCodes: string[] }>(
      '/api/auth/2fa/recovery-codes',
      { method: 'POST', body: { currentPassword } }
    );
    return result.recoveryCodes;
  };

  return { getStatus, beginSetup, enable, regenerateRecoveryCodes };
};
