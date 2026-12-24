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

/** Under flexible billing Stripe records a cancellation as `cancel_at` alone (BIL-16). */
const endsWithPeriod = (
  subscription: Pick<Stripe.Subscription, 'cancel_at_period_end' | 'cancel_at'>,
  periodEnd: number | undefined,
) =>
  subscription.cancel_at_period_end ||
  (subscription.cancel_at !== null &&
    periodEnd !== undefined &&
    subscription.cancel_at <= periodEnd);

/** What Billing keeps of a subscription; only the offer's own Price is the offer (BIL-16). */
export function subscriptionFacts(
  subscription: Pick<
    Stripe.Subscription,
    | 'status'
    | 'cancel_at_period_end'
    | 'cancel_at'
    | 'ended_at'
    | 'latest_invoice'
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
    cancelAtPeriodEnd: endsWithPeriod(subscription, item?.current_period_end),
    endedAt: toDate(subscription.ended_at),
    latestInvoiceId: idOf(subscription.latest_invoice),
  };
}

export const hasEnded = (s: Pick<Subscription, 'status'>) =>
  ENDED_STATUSES.includes(s.status);

/** The subscription an account sees: of those not ended the latest to renew, else the last to end (BIL-21). */
export function currentSubscription<
  T extends Pick<Subscription, 'status' | 'endedAt' | 'currentPeriodEnd'>,
>(subscriptions: readonly T[]): T | null {
  const unended = subscriptions.filter((s) => !hasEnded(s));
  return unended.length > 0
    ? latestBy(unended, (s) => s.currentPeriodEnd)
    : latestBy(subscriptions, (s) => s.endedAt);
}

function latestBy<T>(
  items: readonly T[],
  dateOf: (item: T) => Date | null,
): T | null {
  const timeOf = (item: T) => dateOf(item)?.getTime() ?? 0;
  return items.reduce<T | null>(
    (latest, item) =>
      latest === null || timeOf(item) > timeOf(latest) ? item : latest,
    null,
  );
}
