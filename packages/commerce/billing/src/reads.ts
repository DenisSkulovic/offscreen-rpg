import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import type { BillingDeps } from './deps.js';
import { ENDED_STATUSES, MEMBER_STATUSES } from './deps.js';
import { customerOf } from './customers.js';
import {
  billingInvoice,
  billingOperation,
  billingSubscription,
} from './db/tables.js';
import type { BillingView } from './schemas.js';

type Subscription = typeof billingSubscription.$inferSelect;

/** The account's own view from the projection alone; never calls Stripe (BIL-21, BIL-22). */
export async function readBilling(
  deps: Pick<BillingDeps, 'db'>,
  userId: string,
): Promise<BillingView> {
  const { db } = deps;
  const subscriptions = await db
    .select()
    .from(billingSubscription)
    .where(eq(billingSubscription.userId, userId))
    .orderBy(desc(billingSubscription.syncedAt));
  const unended = subscriptions.filter(
    (s) => !ENDED_STATUSES.includes(s.status),
  );
  const current = unended[0] ?? subscriptions[0] ?? null;
  return {
    mode: 'test',
    membership: subscriptions.some(isMembership) ? 'member' : 'not_member',
    subscription: current && subscriptionView(current),
    latestInvoice: await invoiceView(
      db,
      userId,
      current?.latestInvoiceId ?? null,
    ),
    checkoutInProgress:
      unended.length === 0 && (await checkoutInProgress(db, userId)),
    canSubscribe: unended.length === 0,
    canManage: (await customerOf(db, userId)) !== null,
  };
}

const isMembership = (s: Subscription) =>
  s.offerId !== null && MEMBER_STATUSES.includes(s.status);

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

async function invoiceView(
  db: Executor,
  userId: string,
  invoiceId: string | null,
): Promise<BillingView['latestInvoice']> {
  if (invoiceId === null) {
    return null;
  }
  const [invoice] = await db
    .select()
    .from(billingInvoice)
    .where(
      and(
        eq(billingInvoice.stripeInvoiceId, invoiceId),
        eq(billingInvoice.userId, userId),
      ),
    );
  return invoice
    ? {
        status: invoice.status,
        amountDue: invoice.amountDue,
        amountPaid: invoice.amountPaid,
        currency: invoice.currency,
      }
    : null;
}

async function checkoutInProgress(
  db: Executor,
  userId: string,
): Promise<boolean> {
  const checkouts = await db
    .select({
      state: billingOperation.state,
      expiresAt: billingOperation.expiresAt,
    })
    .from(billingOperation)
    .where(
      and(
        eq(billingOperation.userId, userId),
        eq(billingOperation.kind, 'checkout'),
        inArray(billingOperation.state, ['pending', 'open']),
      ),
    );
  const now = Date.now();
  return checkouts.some(
    (c) => c.state === 'pending' || (c.expiresAt?.getTime() ?? 0) > now,
  );
}
