import { getUserService } from '../service';
import { logger } from '../lib/logger';

const FIRST_RUN_DELAY_MS = 60_000;
const INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * Disable accounts nobody has used for DORMANT_ACCOUNT_DAYS (default 90).
 * Runs shortly after startup and every 6 hours; safe to run on several
 * instances at once. Login also checks, so the sweep only has to be timely,
 * not exact.
 */
export default defineNitroPlugin(() => {
  if (process.env.NODE_ENV === 'test' || process.env.DORMANT_ACCOUNT_DAYS === '0') return;

  const sweep = async () => {
    try {
      const disabled = await getUserService().disableDormantAccounts();
      if (disabled.length > 0) {
        logger.warn('Disabled inactive accounts', { usernames: disabled });
      }
    } catch (error: any) {
      logger.error('Inactive account check failed', { error: error?.message });
    }
  };

  setTimeout(sweep, FIRST_RUN_DELAY_MS).unref();
  setInterval(sweep, INTERVAL_MS).unref();
});
