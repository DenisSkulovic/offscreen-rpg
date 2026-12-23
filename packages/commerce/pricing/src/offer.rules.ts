/*
 * The catalogue: one monthly membership (PRC-1). Its amount and currency live on the
 * Stripe Price; Storyhand holds only which Price is the offer in this environment (PRC-2).
 */

export const MEMBERSHIP_OFFER_ID = 'membership-monthly';

export interface MembershipOffer {
  readonly offerId: typeof MEMBERSHIP_OFFER_ID;
  readonly interval: 'month';
  readonly quantity: 1;
  readonly stripePriceId: string;
}

const PRICE_ID = /^price_[A-Za-z0-9_]{1,250}$/;

/** The offer bound to `STRIPE_MEMBERSHIP_PRICE_ID`, or null when it is unset (PRC-2, PRC-3). */
export function readMembershipOffer(
  env: Readonly<Record<string, string | undefined>>,
): MembershipOffer | null {
  const value = env.STRIPE_MEMBERSHIP_PRICE_ID;
  if (value === undefined || value === '') {
    return null;
  }
  if (!PRICE_ID.test(value)) {
    throw new Error('STRIPE_MEMBERSHIP_PRICE_ID is not a Stripe Price ID');
  }
  return {
    offerId: MEMBERSHIP_OFFER_ID,
    interval: 'month',
    quantity: 1,
    stripePriceId: value,
  };
}
