import { eq, sql } from 'drizzle-orm';
import type Stripe from 'stripe';
import type { Db, Executor } from '@offscreen/db';
import { MEMBERSHIP_OFFER_ID } from '@offscreen/pricing';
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

const toDate = (seconds: number | null | undefined) =>
  seconds === null || seconds === undefined ? null : new Date(seconds * 1000);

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
): Promise<{ userId: string } | { outcome: Exclude<SyncOutcome, 'synced'> }> {
  if (object.livemode) {
    return { outcome: 'livemode_refused' };
  }
  const customerId = idOf(object.customer);
  const [mapped] = customerId
    ? await db
        .select({ userId: billingCustomer.userId })
        .from(billingCustomer)
        .where(eq(billingCustomer.stripeCustomerId, customerId))
    : [];
  if (!mapped) {
    return { outcome: 'unmapped_customer' };
  }
  const claimed = object.metadata?.storyhand_user_id;
  if (claimed !== undefined && claimed !== mapped.userId) {
    return { outcome: 'owner_mismatch' };
  }
  return { userId: mapped.userId };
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
  const item = subscription.items.data[0];
  const priceId = item?.price.id ?? null;
  const customerId = idOf(subscription.customer) ?? '';
  const row = {
    stripeSubscriptionId: subscription.id,
    userId: owner.userId,
    stripeCustomerId: customerId,
    stripePriceId: priceId,
    offerId: priceId === offerPriceId ? MEMBERSHIP_OFFER_ID : null,
    status: subscription.status,
    currentPeriodEnd: toDate(item?.current_period_end),
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
    endedAt: toDate(subscription.ended_at),
    latestInvoiceId: idOf(subscription.latest_invoice),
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
