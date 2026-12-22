import { eq, sql } from 'drizzle-orm';
import type Stripe from 'stripe';
import type { Db, Executor } from '@offscreen/db';
import { projectionOwner, subscriptionFacts } from './decisions.js';
import { idOf, type BillingDeps } from './deps.js';
import {
  billingCustomer,
  billingInvoice,
  billingSubscription,
  billingSyncTicket,
} from './db/tables.js';

/*
 * The local projection of Stripe subscriptions and invoices (BIL-16 to BIL-19). Every sync
 * reads the object from Stripe by id; event payloads are never projected. A ticket taken
 * before the read orders the writes, so an earlier sync never overwrites a later one.
 */

export type SyncOutcome =
  'synced' | 'unmapped_customer' | 'owner_mismatch' | 'livemode_refused';

async function nextTicket(db: Executor): Promise<bigint> {
  const result = await db.execute<{ ticket: string }>(
    sql`select nextval(${billingSyncTicket.seqName}) as ticket`,
  );
  return BigInt(String(result.rows[0]?.ticket));
}

/** The account a Stripe object belongs to, through Billing's mapping only (BIL-17). */
async function ownership(
  db: Executor,
  object: {
    customer: string | { id: string } | null;
    livemode: boolean;
    metadata?: Stripe.Metadata | null;
  },
) {
  const customerId = idOf(object.customer);
  const [mapped] = customerId
    ? await db
        .select({ userId: billingCustomer.userId })
        .from(billingCustomer)
        .where(eq(billingCustomer.stripeCustomerId, customerId))
    : [];
  return projectionOwner(object, mapped?.userId);
}

/** Write one subscription read from Stripe, unless a later sync already wrote it (BIL-18). */
async function projectSubscription(
  db: Db,
  subscription: Stripe.Subscription,
  ticket: bigint,
  offerPriceId: string,
): Promise<SyncOutcome> {
  const owner = await ownership(db, subscription);
  if (!('userId' in owner)) {
    return owner.outcome;
  }
  const row = {
    ...subscriptionFacts(subscription, offerPriceId),
    stripeSubscriptionId: subscription.id,
    userId: owner.userId,
    stripeCustomerId: idOf(subscription.customer) ?? '',
    syncTicket: ticket,
    syncedAt: new Date(),
  };
  await db
    .insert(billingSubscription)
    .values(row)
    .onConflictDoUpdate({
      target: billingSubscription.stripeSubscriptionId,
      set: row,
      setWhere: sql`${billingSubscription.syncTicket} < excluded.sync_ticket`,
    });
  const invoice = subscription.latest_invoice;
  if (invoice !== null && typeof invoice === 'object') {
    await projectInvoice(db, invoice, ticket);
  }
  return 'synced';
}

/** Write one invoice read from Stripe, under the same ticket rule (BIL-19). */
async function projectInvoice(
  db: Db,
  invoice: Stripe.Invoice,
  ticket: bigint,
): Promise<SyncOutcome> {
  const owner = await ownership(db, { ...invoice, metadata: null });
  if (!('userId' in owner)) {
    return owner.outcome;
  }
  const row = {
    stripeInvoiceId: invoice.id,
    stripeSubscriptionId: idOf(
      invoice.parent?.subscription_details?.subscription,
    ),
    userId: owner.userId,
    status: invoice.status,
    amountDue: invoice.amount_due,
    amountPaid: invoice.amount_paid,
    currency: invoice.currency,
    syncTicket: ticket,
    syncedAt: new Date(),
  };
  await db
    .insert(billingInvoice)
    .values(row)
    .onConflictDoUpdate({
      target: billingInvoice.stripeInvoiceId,
      set: row,
      setWhere: sql`${billingInvoice.syncTicket} < excluded.sync_ticket`,
    });
  return 'synced';
}

/** Read one subscription from Stripe with its latest invoice and project it (BIL-16). */
export async function syncSubscription(
  deps: BillingDeps,
  subscriptionId: string,
): Promise<SyncOutcome> {
  const ticket = await nextTicket(deps.db);
  const subscription = await deps.stripe.subscriptions.retrieve(
    subscriptionId,
    {
      expand: ['latest_invoice'],
    },
  );
  return projectSubscription(
    deps.db,
    subscription,
    ticket,
    deps.config.offer.stripePriceId,
  );
}

/** Read one invoice from Stripe, project it, then sync its subscription. */
export async function syncInvoice(
  deps: BillingDeps,
  invoiceId: string,
): Promise<SyncOutcome> {
  const ticket = await nextTicket(deps.db);
  const invoice = await deps.stripe.invoices.retrieve(invoiceId);
  const outcome = await projectInvoice(deps.db, invoice, ticket);
  const subscriptionId = idOf(
    invoice.parent?.subscription_details?.subscription,
  );
  if (outcome !== 'synced' || subscriptionId === null) {
    return outcome;
  }
  return syncSubscription(deps, subscriptionId);
}

/** List every subscription of one Customer from Stripe and project each (BIL-6, BIL-23). */
export async function syncCustomer(
  deps: BillingDeps,
  customerId: string,
): Promise<void> {
  const ticket = await nextTicket(deps.db);
  const list = await deps.stripe.subscriptions.list({
    customer: customerId,
    status: 'all',
    limit: 20,
    expand: ['data.latest_invoice'],
  });
  for (const subscription of list.data) {
    await projectSubscription(
      deps.db,
      subscription,
      ticket,
      deps.config.offer.stripePriceId,
    );
  }
  await deps.db
    .update(billingCustomer)
    .set({ syncedAt: sql`now()` })
    .where(eq(billingCustomer.stripeCustomerId, customerId));
}
