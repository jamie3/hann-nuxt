import { requireRole, BILLING_ROLE } from '~/server/utils/require-admin';
import { CreditCardRepository } from '~/server/repository/credit-card-repository';
import { useDB } from '~/server/utils/db';
import { decrypt, maskCardNumber } from '~/server/utils/encryption';
import { withErrorHandler } from '~/server/utils/error-handler';

/**
 * Return the referral's card in masked form only (last 4 digits + expiry).
 * Full card details require password re-entry via POST .../credit-card/reveal,
 * which is audit logged.
 */
export default defineEventHandler(
  withErrorHandler(async (event) => {
    // Card data and payment links need the billing role
    await requireRole(event, BILLING_ROLE);

    const id = getRouterParam(event, 'id');

    if (!id) {
      throw createError({ statusCode: 400, message: 'Referral ID is required' });
    }

    const creditCardRepository = new CreditCardRepository(useDB());
    const creditCard = await creditCardRepository.findByReferralId(id);

    if (!creditCard) {
      return { success: true, creditCard: null };
    }

    return {
      success: true,
      creditCard: {
        id: creditCard.id.toString(),
        referral_id: creditCard.referral_id.toString(),
        card_number_masked: maskCardNumber(decrypt(creditCard.card_number_encrypted)),
        // Expiry is shown to flag expired cards; it is not sensitive auth data
        expiry: decrypt(creditCard.expiry_encrypted),
        has_cvv: !!creditCard.cvv_encrypted,
        created_at: creditCard.created_at.toISOString(),
        updated_at: creditCard.updated_at.toISOString(),
      },
    };
  }, 'Get Credit Card (masked)')
);
