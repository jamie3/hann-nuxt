import { getTwoFactorService } from '../../../service';
import { withErrorHandler } from '../../../utils/error-handler';

/** The signed-in user's two-factor status. */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    const session = await requireUserSession(event);
    return await getTwoFactorService().getStatus(Number(session.user.id));
  }, 'Two-factor status')
);
