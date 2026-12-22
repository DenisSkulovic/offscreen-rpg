import type Stripe from 'stripe';
import { MEMBERSHIP_OFFER_ID } from '@offscreen/pricing';
import { ENDED_STATUSES, idOf, MEMBER_STATUSES } from './deps.js';
import type {
  billingInvoice,
  billingOperation,
  billingSubscription,
} from './db/tables.js';
import { errorCode, isMissing, SAVED_SERVER_ERROR } from './operations.js';
import type { BillingView } from './schemas.js';

/*
 * What Billing decides, from facts already read: no database, no Stripe call, no clock. The
 * modules beside this one read the facts, ask, and write the answer.
 */

type Operation = typeof billingOperation.$inferSelect;
type Subscription = typeof billingSubscription.$inferSelect;
type Invoice = typeof billingInvoice.$inferSelect;

const MINUTE_MS = 60_000;
/** Stripe keeps idempotency keys for at least 24 hours; replay a Customer create within 23. */
const CUSTOMER_REPLAY_MS = 23 * 60 * MINUTE_MS;
/** A Checkout replay must keep `expires_at` ≥ 30 minutes ahead of an expiry set at +60. */
const CHECKOUT_REPLAY_MS = 25 * MINUTE_MS;
/** An open session this close to its expiry is checked with Stripe before reuse. */
const EXPIRY_MARGIN_MS = MINUTE_MS;
/** Stripe's search index may lag a create; trust "not found" only this long after the last attempt. */
const SEARCH_LAG_MS = 5 * MINUTE_MS;
/** An event is attempted at most this many times before it is left for an operator. */
export const MAX_ATTEMPTS = 10;

/** What becomes of a checkout operation in flight (BIL-7 to BIL-9). */
export function checkoutStep(
  operation: Pick<Operation, 'state' | 'expiresAt' | 'createdAt'>,
  now: number,
): 'reuse' | 'ask_stripe' | 'replay' | 'abandon' {
  if (operation.state === 'open') {
    const left = (operation.expiresAt?.getTime() ?? 0) - now;
    return left > EXPIRY_MARGIN_MS ? 'reuse' : 'ask_stripe';
  }
  return now - operation.createdAt.getTime() < CHECKOUT_REPLAY_MS
    ? 'replay'
    : 'abandon';
}

/** A pending Customer create is replayed while its key is kept and holds no server error (BIL-4). */
export function customerStep(
  operation: Pick<Operation, 'errorCode' | 'createdAt'>,
  now: number,
): 'replay' | 'search' {
  return now - operation.createdAt.getTime() < CUSTOMER_REPLAY_MS &&
    operation.errorCode !== SAVED_SERVER_ERROR
    ? 'replay'
    : 'search';
}

/** What a search that found no Customer means, while Stripe's index may lag (BIL-4). */
export function customerNotFound(
  operation: Pick<Operation, 'updatedAt'>,
  now: number,
): 'retry_later' | 'abandoned' {
  return now - operation.updatedAt.getTime() < SEARCH_LAG_MS
    ? 'retry_later'
    : 'abandoned';
}

/** The Stripe object an event makes Billing read again; null for an event it ignores (BIL-15). */
export function eventObject(event: {
  readonly type: string;
  readonly objectId: string | null;
}): {
  readonly kind: 'session' | 'subscription' | 'invoice';
  readonly id: string;
} | null {
  const { type, objectId: id } = event;
  if (id === null) {
    return null;
  }
  if (
    type === 'checkout.session.completed' ||
    type === 'checkout.session.expired'
  ) {
    return { kind: 'session', id };
  }
  if (type.startsWith('customer.subscription.')) {
    return { kind: 'subscription', id };
  }
  return type.startsWith('invoice.') ? { kind: 'invoice', id } : null;
}

/** What an error while handling an event's `attempts`-th attempt means for it (BIL-14). */
export function afterEventError(
  attempts: number,
  error: unknown,
):
  | { readonly status: 'gone' }
  | { readonly status: 'retry' | 'failed'; readonly code: string } {
  if (isMissing(error)) {
    return { status: 'gone' };
  }
  return {
    status: attempts >= MAX_ATTEMPTS ? 'failed' : 'retry',
    code: errorCode(error),
  };
}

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

const hasEnded = (s: Pick<Subscription, 'status'>) =>
  ENDED_STATUSES.includes(s.status);

/** The subscription an account sees: one that has not ended, else its latest (BIL-21). */
export function currentSubscription<T extends Pick<Subscription, 'status'>>(
  latestFirst: readonly T[],
): T | null {
  return latestFirst.find((s) => !hasEnded(s)) ?? latestFirst[0] ?? null;
}

function subscriptionView(
  s: Subscription,
): NonNullable<BillingView['subscription']> {
  return {
    status: s.status,
    offer: s.offerId === null ? null : 'membership-monthly',
    currentPeriodEnd: s.currentPeriodEnd?.toISOString() ?? null,
    cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    endedAt: s.endedAt?.toISOString() ?? null,
  };
}

/** The account's own view of what Billing holds for it (BIL-21, BIL-22). */
export function accountView(
  facts: {
    readonly subscriptions: readonly Subscription[];
    readonly latestInvoice: Invoice | undefined;
    /** Its checkout operations pending or open. */
    readonly checkouts: readonly Pick<Operation, 'state' | 'expiresAt'>[];
    readonly hasCustomer: boolean;
  },
  now: number,
): BillingView {
  const current = currentSubscription(facts.subscriptions);
  const canSubscribe = current === null || hasEnded(current);
  const invoice = facts.latestInvoice;
  return {
    mode: 'test',
    membership: facts.subscriptions.some(
      (s) => s.offerId !== null && MEMBER_STATUSES.includes(s.status),
    )
      ? 'member'
      : 'not_member',
    subscription: current && subscriptionView(current),
    latestInvoice: invoice
      ? {
          status: invoice.status,
          amountDue: invoice.amountDue,
          amountPaid: invoice.amountPaid,
          currency: invoice.currency,
        }
      : null,
    checkoutInProgress:
      canSubscribe &&
      facts.checkouts.some(
        (c) => c.state === 'pending' || (c.expiresAt?.getTime() ?? 0) > now,
      ),
    canSubscribe,
    canManage: facts.hasCustomer,
  };
}
