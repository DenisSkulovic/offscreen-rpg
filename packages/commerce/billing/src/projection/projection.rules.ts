import type Stripe from 'stripe';
import { MEMBERSHIP_OFFER_ID } from '@offscreen/pricing';
import type { billingSubscription } from '../db/tables/billing.table.js';
import { idOf } from '../stripe/stripe-object.rules.js';
import { ENDED_STATUSES } from './projection.types.js';

/** The account an object is projected for, or the outcome that says why it is not. */
export type ProjectionOwner =
  | { readonly userId: string }
  | {
      readonly outcome:
        'livemode_refused' | 'unmapped_customer' | 'owner_mismatch';
    };

type Subscription = typeof billingSubscription.$inferSelect;
type CancellationFacts = Pick<
  Stripe.Subscription,
  'cancel_at_period_end' | 'cancel_at'
>;

/** The account a Stripe object is projected for, or why it is not (BIL-17, BIL-95, BIL-96). */
export function projectionOwner(
  object: {
    readonly livemode: boolean;
    readonly metadata?: Stripe.Metadata | null;
  },
  mappedUserId: string | undefined,
): ProjectionOwner {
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

/** What Billing keeps of a subscription; only the offer's own Price is the offer (BIL-16, BIL-93). */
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

/** Any other status blocks a new checkout (BIL-56). */
export function hasEnded({ status }: Pick<Subscription, 'status'>): boolean {
  return ENDED_STATUSES.includes(status);
}

/** The subscription an account sees: of those not ended the latest to renew, else the last to end (BIL-100, BIL-101). */
export function currentSubscription<
  T extends Pick<Subscription, 'status' | 'endedAt' | 'currentPeriodEnd'>,
>(subscriptions: readonly T[]): T | undefined {
  const unended = subscriptions.filter(
    (subscription) => !hasEnded(subscription),
  );
  return unended.length > 0
    ? latestBy(unended, ({ currentPeriodEnd }) => currentPeriodEnd)
    : latestBy(subscriptions, ({ endedAt }) => endedAt);
}

function toDate(seconds: number | null | undefined): Date | null {
  return seconds === null || seconds === undefined
    ? null
    : new Date(seconds * 1000);
}

/** Under flexible billing Stripe records a cancellation as `cancel_at` alone (BIL-94). */
function endsWithPeriod(
  { cancel_at_period_end, cancel_at }: CancellationFacts,
  periodEnd: number | undefined,
): boolean {
  return (
    cancel_at_period_end ||
    (cancel_at !== null && periodEnd !== undefined && cancel_at <= periodEnd)
  );
}

/** The first of the latest; an item without a date counts as the oldest. */
function latestBy<T>(
  items: readonly T[],
  dateOf: (item: T) => Date | null,
): T | undefined {
  const timeOf = (item: T): number => dateOf(item)?.getTime() ?? 0;
  return items.reduce<T | undefined>(
    (latest, item) =>
      latest === undefined || timeOf(item) > timeOf(latest) ? item : latest,
    undefined,
  );
}
