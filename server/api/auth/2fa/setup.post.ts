import { getTwoFactorService } from '../../../service';
import { withErrorHandler } from '../../../utils/error-handler';
import { rateLimit } from '../../../utils/rate-limiter';

/**
 * Start setting up two-factor: returns a new secret as a QR code (and as text
 * for typing in). Not active until confirmed with a code (enable.post).
 */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    rateLimit(event, { max: 10, windowMs: 15 * 60_000, keyPrefix: '2fa-setup' });
    const session = await requireUserSession(event);
    return await getTwoFactorService().beginSetup(Number(session.user.id));
  }, 'Two-factor setup')
);
