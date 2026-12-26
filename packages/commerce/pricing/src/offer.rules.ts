/** The monthly membership, bound to the Stripe Price that holds its amount (PRC-1, PRC-5). */
export interface MembershipOffer {
  readonly offerId: typeof MEMBERSHIP_OFFER_ID;
  readonly interval: 'month';
  readonly quantity: 1;
  readonly stripePriceId: string;
}

export const MEMBERSHIP_OFFER_ID = 'membership-monthly';

const PRICE_ID = /^price_[A-Za-z0-9_]{1,250}$/;

/** Throws when the setting holds something else than a Price ID, without quoting it (PRC-3, PRC-7). */
export function findMembershipOffer(
  env: Readonly<Record<string, string | undefined>>,
): MembershipOffer | undefined {
  const stripePriceId = env.STRIPE_MEMBERSHIP_PRICE_ID;
  if (stripePriceId === undefined || stripePriceId === '') {
    return undefined;
  }
  if (!PRICE_ID.test(stripePriceId)) {
    throw new Error('STRIPE_MEMBERSHIP_PRICE_ID is not a Stripe Price ID');
  }
  return {
    offerId: MEMBERSHIP_OFFER_ID,
    interval: 'month',
    quantity: 1,
    stripePriceId,
  };
}
