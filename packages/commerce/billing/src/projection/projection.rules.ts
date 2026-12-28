import type Stripe from 'stripe';
import { MEMBERSHIP_OFFER_ID } from '@offscreen/pricing';
import type { billingSubscription } from '../db/tables/billing.table.js';
import { isMissing } from '../stripe/stripe-error.rules.js';
import { idOf } from '../stripe/stripe-object.rules.js';
import { ENDED_STATUSES } from './projection.types.js';

/** The account an object is projected for, or the outcome that says why it is not. */
export type ProjectionOwner =
  | { readonly userId: string }
  | {
      readonly outcome:
        'livemode_refused' | 'unmapped_customer' | 'owner_mismatch';
    };

/** What recognizes the offer: the Price it sells now, and the product of that Price. */
export interface OfferAtStripe {
  readonly priceId: string;
  /** Not asked for where the subscription is at the offer's own Price (BIL-156). */
  readonly productId?: string | undefined;
}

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

/** The link a subscription asks for, if it may make one: never a live-mode one (BIL-186, BIL-187). */
export function linkClaim(subscription: {
  readonly livemode: boolean;
  readonly customer: string | { readonly id: string } | null;
  readonly metadata?: Stripe.Metadata | null;
}): { readonly userId: string; readonly customerId: string } | undefined {
  const userId = subscription.metadata?.storyhand_user_id;
  const customerId = idOf(subscription.customer);
  return subscription.livemode || userId === undefined || customerId === null
    ? undefined
    : { userId, customerId };
}

/** What a failed read of the offer's Price is thrown as: a missing one is no missing object of an event (BIL-158). */
export function offerPriceError(error: unknown): unknown {
  return isMissing(error)
    ? Object.assign(
        new Error('Stripe has no Price of the offer', { cause: error }),
        { name: 'membership_price_missing' },
      )
    : error;
}

/** What Billing keeps of a subscription; the offer is every Price of the offer's product (BIL-16, BIL-93). */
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
        readonly price: {
          readonly id: string;
          readonly product: string | { readonly id: string };
        };
        readonly current_period_end: number;
      }[];
    };
  },
  offer: OfferAtStripe,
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
  return {
    stripePriceId: item?.price.id ?? null,
    offerId: isOfOffer(item?.price, offer) ? MEMBERSHIP_OFFER_ID : null,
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

function isOfOffer(
  price:
    | {
        readonly id: string;
        readonly product: string | { readonly id: string };
      }
    | undefined,
  { priceId, productId }: OfferAtStripe,
): boolean {
  return (
    price !== undefined &&
    (price.id === priceId || idOf(price.product) === productId)
  );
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
