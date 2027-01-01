import { MEMBERSHIP_OFFER_ID } from '@offscreen/pricing';
import type {
  billingInvoice,
  billingSubscription,
} from '../db/tables/index.js';
import { decideCheckoutStep } from '../checkout/checkout.rules.js';
import type { Operation } from '../checkout/checkout.types.js';
import {
  currentSubscription,
  hasEnded,
} from '../subscriptions/projection.rules.js';
import { MEMBER_STATUSES } from '../subscriptions/projection.types.js';
import type { BillingView } from '../schemas/billing-view.schema.js';

/** When the account's Customer was last synced, and when its open checkout opened. */
export interface SyncMoments {
  readonly syncedAt: Date | undefined;
  readonly checkoutOpenedAt: Date | undefined;
}

/** What Billing holds for an account. */
export interface AccountFacts {
  readonly subscriptions: readonly Subscription[];
  readonly latestInvoice: Invoice | undefined;
  /** Its checkout operation pending or open. */
  readonly checkout:
    Pick<Operation, 'state' | 'expiresAt' | 'createdAt'> | undefined;
  readonly hasCustomer: boolean;
  /** An order to end its membership is unfinished. */
  readonly isMembershipEnding: boolean;
}

type Subscription = typeof billingSubscription.$inferSelect;
type Invoice = typeof billingInvoice.$inferSelect;

const REFRESH_QUIET_MS = 10_000;

/**
 * A Customer synced this recently is not read from Stripe again (BIL-108), unless its open checkout
 * opened after that: the payment may have come since (BIL-109).
 */
export function isRecentlySynced(
  { syncedAt, checkoutOpenedAt }: SyncMoments,
  now: Date,
): boolean {
  return (
    syncedAt !== undefined &&
    now.getTime() - syncedAt.getTime() < REFRESH_QUIET_MS &&
    (checkoutOpenedAt === undefined || checkoutOpenedAt <= syncedAt)
  );
}

/** The account's own view of what Billing holds for it (BIL-22, BIL-99, BIL-102 to BIL-104, BIL-143, BIL-144, BIL-231). */
export function accountView(facts: AccountFacts, now: Date): BillingView {
  const current = currentSubscription(facts.subscriptions);
  const canSubscribe =
    !facts.isMembershipEnding && (current === undefined || hasEnded(current));
  const invoice = facts.latestInvoice;
  return {
    mode: 'test',
    membership: facts.subscriptions.some(
      ({ offerId, status }) =>
        offerId !== null && MEMBER_STATUSES.includes(status),
    )
      ? 'member'
      : 'not_member',
    subscription: current === undefined ? null : subscriptionView(current),
    latestInvoice: invoice
      ? {
          status: invoice.status,
          amountDue: invoice.amountDue,
          amountPaid: invoice.amountPaid,
          currency: invoice.currency,
        }
      : null,
    checkoutInProgress: canSubscribe && isInProgress(facts.checkout, now),
    canSubscribe,
    canManage: !facts.isMembershipEnding && facts.hasCustomer,
    membershipEnding: facts.isMembershipEnding,
    unconfirmed: false,
  };
}

function subscriptionView(
  subscription: Subscription,
): NonNullable<BillingView['subscription']> {
  return {
    status: subscription.status,
    offer: subscription.offerId === null ? null : MEMBERSHIP_OFFER_ID,
    currentPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null,
    cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
    endedAt: subscription.endedAt?.toISOString() ?? null,
  };
}

/** A checkout open and before its expiry, or pending and still to be sent again (BIL-102). */
function isInProgress(checkout: AccountFacts['checkout'], now: Date): boolean {
  if (checkout === undefined) {
    return false;
  }
  return checkout.state === 'pending'
    ? decideCheckoutStep(checkout, now) === 'replay'
    : (checkout.expiresAt?.getTime() ?? 0) > now.getTime();
}
