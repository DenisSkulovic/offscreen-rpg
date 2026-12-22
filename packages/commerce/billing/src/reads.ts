import { and, desc, eq } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import type { BillingDeps } from './deps.js';
import { customerOf } from './customers.js';
import { accountView, currentSubscription } from './decisions.js';
import { billingInvoice, billingSubscription } from './db/tables.js';
import { findInFlight } from './operations.js';
import type { BillingView } from './schemas.js';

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
  const invoiceId = currentSubscription(subscriptions)?.latestInvoiceId;
  return accountView(
    {
      subscriptions,
      latestInvoice: invoiceId
        ? await invoiceOf(db, userId, invoiceId)
        : undefined,
      checkouts: await findInFlight(db, userId, 'checkout'),
      hasCustomer: (await customerOf(db, userId)) !== null,
    },
    Date.now(),
  );
}

async function invoiceOf(db: Executor, userId: string, invoiceId: string) {
  const [invoice] = await db
    .select()
    .from(billingInvoice)
    .where(
      and(
        eq(billingInvoice.stripeInvoiceId, invoiceId),
        eq(billingInvoice.userId, userId),
      ),
    );
  return invoice;
}
