import { createHash } from 'crypto';
import { logger } from '../lib/logger';

/**
 * Check a password against Have I Been Pwned's list of breached passwords,
 * using its k-anonymity range API: only the first 5 hex characters of the
 * password's SHA-1 hash are sent, never the password or its full hash.
 * https://haveibeenpwned.com/API/v3#PwnedPasswords
 *
 * Returns true if breached, false if not, and null if the check couldn't be
 * done (network error, timeout); callers let the password through then, so
 * an outage doesn't stop anyone setting a password.
 *
 * Disable with BREACHED_PASSWORD_CHECK=false.
 */
export async function isPasswordBreached(
  password: string,
  fetchImpl: typeof fetch = fetch
): Promise<boolean | null> {
  const hash = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);

  try {
    const response = await fetchImpl(`https://api.pwnedpasswords.com/range/${prefix}`, {
      // Padding hides how many suffixes share the prefix from network observers
      headers: { 'Add-Padding': 'true', 'User-Agent': 'password-breach-check' },
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) {
      logger.warn('Breached password check unavailable', { status: response.status });
      return null;
    }

    const body = await response.text();
    for (const line of body.split('\n')) {
      const [lineSuffix, count] = line.trim().split(':');
      if (lineSuffix === suffix) {
        // Padding entries have a count of 0
        return Number(count) > 0;
      }
    }
    return false;
  } catch (error: any) {
    logger.warn('Breached password check failed', { error: error?.message });
    return null;
  }
}

/** Throw a 400 if the password is known to have been breached. */
export async function assertPasswordNotBreached(
  password: string,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  if (process.env.BREACHED_PASSWORD_CHECK === 'false') return;

  if ((await isPasswordBreached(password, fetchImpl)) === true) {
    throw Object.assign(
      new Error(
        'This password has appeared in a data breach, so attackers will try it. Please choose a different password.'
      ),
      { statusCode: 400 }
    );
  }
}
