import type Stripe from 'stripe';
import { MEMBERSHIP_OFFER_ID } from '@offscreen/pricing';
import type { billingSubscription } from '../db/tables/billing.table.js';
import { idOf } from '../stripe/stripe-object.rules.js';
import { ENDED_STATUSES } from './projection.types.js';

type Subscription = typeof billingSubscription.$inferSelect;

/** The account a Stripe object is projected for, or why it is not (BIL-17). */
export function projectionOwner(
  object: {
    readonly livemode: boolean;
    readonly metadata?: Stripe.Metadata | null;
  },
  mappedUserId: string | undefined,
):
  | { readonly userId: string }
  | {
      readonly outcome:
        'livemode_refused' | 'unmapped_customer' | 'owner_mismatch';
    } {
  if (object.livemode) {
    return { outcome: 'livemode_refused' };
  }
  if (mappedUserId === undefined) {
    return { outcome: 'unmapped_customer' };
  }
  const claimed = object.metadata?.storyhand_user_id;
  return claimed !== undefined && claimed !== mappedUserId
    ? { outcome: 'owner_mismatch' }
    : { userId: mappedUserId };
}

const toDate = (seconds: number | null | undefined) =>
  seconds === null || seconds === undefined ? null : new Date(seconds * 1000);

/** What Billing keeps of a subscription; only the offer's own Price is the offer (BIL-16). */
export function subscriptionFacts(
  subscription: Pick<
    Stripe.Subscription,
    'status' | 'cancel_at_period_end' | 'ended_at' | 'latest_invoice'
  > & {
    readonly items: {
      readonly data: readonly {
        readonly price: { readonly id: string };
        readonly current_period_end: number;
      }[];
    };
  },
  offerPriceId: string,
): Pick<
  Subscription,
  | 'stripePriceId'
  | 'offerId'
  | 'status'
  | 'currentPeriodEnd'
  | 'cancelAtPeriodEnd'
  | 'endedAt'
  | 'latestInvoiceId'
> {
  const item = subscription.items.data[0];
  const priceId = item?.price.id ?? null;
  return {
    stripePriceId: priceId,
    offerId: priceId === offerPriceId ? MEMBERSHIP_OFFER_ID : null,
    status: subscription.status,
    currentPeriodEnd: toDate(item?.current_period_end),
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
    endedAt: toDate(subscription.ended_at),
    latestInvoiceId: idOf(subscription.latest_invoice),
  };
}

export const hasEnded = (s: Pick<Subscription, 'status'>) =>
  ENDED_STATUSES.includes(s.status);

/** The subscription an account sees: one that has not ended, else its latest (BIL-21). */
export function currentSubscription<T extends Pick<Subscription, 'status'>>(
  latestFirst: readonly T[],
): T | null {
  return latestFirst.find((s) => !hasEnded(s)) ?? latestFirst[0] ?? null;
}
