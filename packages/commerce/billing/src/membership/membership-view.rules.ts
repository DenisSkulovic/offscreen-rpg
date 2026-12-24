import { MEMBERSHIP_OFFER_ID } from '@offscreen/pricing';
import type {
  billingInvoice,
  billingSubscription,
} from '../db/tables/billing.table.js';
import type { Operation } from '../checkout/checkout.types.js';
import {
  currentSubscription,
  hasEnded,
} from '../projection/projection.rules.js';
import { MEMBER_STATUSES } from '../projection/projection.types.js';
import type { BillingView } from '../schemas/billing-view.schema.js';

type Subscription = typeof billingSubscription.$inferSelect;
type Invoice = typeof billingInvoice.$inferSelect;

const REFRESH_QUIET_MS = 10_000;

/**
 * A Customer synced this recently is not read from Stripe again (BIL-23), unless its checkout in
 * progress opened after that: the payment may have come since.
 */
export function isRecentlySynced(
  syncedAt: Date | null,
  checkoutOpenedAt: Date | null,
  now: number,
): boolean {
  return (
    syncedAt !== null &&
    now - syncedAt.getTime() < REFRESH_QUIET_MS &&
    (checkoutOpenedAt === null || checkoutOpenedAt <= syncedAt)
  );
}

function subscriptionView(
  s: Subscription,
): NonNullable<BillingView['subscription']> {
  return {
    status: s.status,
    offer: s.offerId === null ? null : MEMBERSHIP_OFFER_ID,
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
