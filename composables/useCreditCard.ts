export interface RevealedCreditCard {
  card_number: string;
  expiry: string;
  cvv: string | null;
}

interface RevealCreditCardResponse {
  success: boolean;
  creditCard: RevealedCreditCard;
}

export const useCreditCard = () => {
  /**
   * Fetch full card details. Requires the current user's password; every
   * attempt is recorded in the credit card audit log.
   */
  const revealCreditCard = async (
    referralId: string,
    password: string
  ): Promise<RevealedCreditCard> => {
    const response = await $fetch<RevealCreditCardResponse>(
      `/api/referral/${referralId}/credit-card/reveal`,
      { method: 'POST', body: { password } }
    );
    return response.creditCard;
  };

  return { revealCreditCard };
};
