import type Stripe from 'stripe';

/**
 * The key of the create of the account's Customer, the same at every press and after a restore
 * (BIL-180). When the parameters of the create change, the key needs a new form: Stripe refuses a
 * kept key that comes with others.
 */
export function customerKey(userId: string): string {
  return `storyhand-billing-customer-${userId}`;
}

/** The search results that carry the account, newest first (BIL-47, BIL-183). */
export function ownCustomers<
  T extends Pick<Stripe.Customer, 'metadata' | 'created'>,
>(found: readonly T[], userId: string): T[] {
  return found
    .filter((customer) => customer.metadata.storyhand_user_id === userId)
    .toSorted((a, b) => b.created - a.created);
}
