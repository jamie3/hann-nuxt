import { requireRole, BILLING_ROLE } from '~/server/utils/require-admin';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { CreditCardRepository } from '~/server/repository/credit-card-repository';
import { useDB } from '~/server/utils/db';
import { decrypt } from '~/server/utils/encryption';
import { withErrorHandler } from '~/server/utils/error-handler';
import { rateLimit } from '~/server/utils/rate-limiter';
import { logCardAccess, requireSessionUserId } from '~/server/utils/card-audit';

const revealSchema = z.object({
  password: z.string().min(1, 'Password is required').max(200),
});

/**
 * Return full card details for a referral.
 *
 * Requires the logged-in user to re-enter their password. Every attempt,
 * successful or not, is written to credit_card_access_log before anything is
 * returned.
 */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    // Card data and payment links need the billing role
    await requireRole(event, BILLING_ROLE);

    const userId = await requireSessionUserId(event);

    // Limit password guessing through this endpoint (per user + IP)
    rateLimit(event, { max: 10, windowMs: 15 * 60 * 1000, keyPrefix: `card-reveal:${userId}` });

    const referralIdParam = getRouterParam(event, 'id');
    const referralId = parseInt(referralIdParam ?? '', 10);
    if (!Number.isFinite(referralId)) {
      throw createError({ statusCode: 400, message: 'Referral ID is required' });
    }

    const parsed = revealSchema.safeParse(await readBody(event));
    if (!parsed.success) {
      throw createError({
        statusCode: 400,
        message: parsed.error.issues[0]?.message ?? 'Invalid request',
      });
    }

    const db = useDB();

    const user = await db
      .selectFrom('user')
      .select(['password', 'locked', 'disabled'])
      .where('id', '=', userId)
      .executeTakeFirst();

    const passwordOk =
      !!user &&
      !user.locked &&
      !user.disabled &&
      (await bcrypt.compare(parsed.data.password, user.password));

    if (!passwordOk) {
      await logCardAccess(event, { referralId, userId, action: 'reveal_denied' });
      throw createError({ statusCode: 403, message: 'Incorrect password' });
    }

    const creditCard = await new CreditCardRepository(db).findByReferralId(String(referralId));
    if (!creditCard) {
      throw createError({ statusCode: 404, message: 'No credit card on file' });
    }

    // Audit BEFORE returning data: if this fails, nothing is revealed
    await logCardAccess(event, { referralId, userId, action: 'reveal' });

    return {
      success: true,
      creditCard: {
        card_number: decrypt(creditCard.card_number_encrypted),
        expiry: decrypt(creditCard.expiry_encrypted),
        cvv: creditCard.cvv_encrypted ? decrypt(creditCard.cvv_encrypted) : null,
      },
    };
  }, 'Reveal Credit Card')
);
