import { sql } from 'drizzle-orm';
import type Stripe from 'stripe';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * The Checkout Session create an operation sends, with its exact parameters (BIL-55). Rows of the
 * kind 'customer' from an earlier build hold another shape; nothing reads them.
 */
export interface OperationRequest {
  readonly checkout: Stripe.Checkout.SessionCreateParams;
}

/** Orders projection writes: a sync that started earlier never overwrites a later one (BIL-18). */
export const billingSyncTicket = pgSequence('billing_sync_ticket');

/** The account ↔ Stripe Customer mapping (BIL-3, BIL-43). */
export const billingCustomer = pgTable(
  'billing_customer',
  {
    userId: text('user_id').primaryKey(),
    stripeCustomerId: text('stripe_customer_id').notNull().unique(),
    livemode: testMode(),
    createdAt: ts('created_at').notNull().defaultNow(),
    /** When its subscriptions were last listed from Stripe (BIL-108). */
    syncedAt: ts('synced_at'),
  },
  (t) => [check('billing_customer_livemode_check', sql`${t.livemode} = false`)],
);

/**
 * One Stripe mutation whose outcome can be lost, committed with its key and exact request
 * before it is sent (BIL-55). At most one in flight per account and kind (BIL-7).
 */
export const billingOperation = pgTable(
  'billing_operation',
  {
    id: uuid('id').primaryKey(),
    userId: text('user_id').notNull(),
    kind: text('kind', { enum: ['customer', 'checkout'] }).notNull(),
    state: text('state', {
      enum: ['pending', 'open', 'succeeded', 'failed', 'expired', 'abandoned'],
    }).notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    /** The exact parameters sent, replayed unchanged with the same key. */
    request: jsonb('request').$type<OperationRequest>().notNull(),
    stripeObjectId: text('stripe_object_id'),
    url: text('url'),
    expiresAt: ts('expires_at'),
    /** When a refresh last read its session from Stripe (BIL-191). */
    sessionReadAt: ts('session_read_at'),
    /** Stripe's code for a failed operation; `api_error` on a pending one is left by an earlier build. */
    errorCode: text('error_code'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check(
      'billing_operation_kind_check',
      sql`${t.kind} in ('customer', 'checkout')`,
    ),
    check(
      'billing_operation_state_check',
      sql`${t.state} in ('pending', 'open', 'succeeded', 'failed', 'expired', 'abandoned')`,
    ),
    uniqueIndex('billing_operation_in_flight_key')
      .on(t.userId, t.kind)
      .where(sql`state in ('pending', 'open')`),
    index('billing_operation_state_idx').on(t.state, t.createdAt),
  ],
);

/** Projection of a Stripe subscription; Stripe is the authority (BIL-16). */
export const billingSubscription = pgTable(
  'billing_subscription',
  {
    stripeSubscriptionId: text('stripe_subscription_id').primaryKey(),
    userId: text('user_id').notNull(),
    stripeCustomerId: text('stripe_customer_id').notNull(),
    stripePriceId: text('stripe_price_id'),
    /** The membership offer when the Price belongs to the offer's product; otherwise null (BIL-93). */
    offerId: text('offer_id'),
    status: text('status').notNull(),
    currentPeriodEnd: ts('current_period_end'),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull(),
    endedAt: ts('ended_at'),
    latestInvoiceId: text('latest_invoice_id'),
    livemode: testMode(),
    syncTicket: bigint('sync_ticket', { mode: 'bigint' }).notNull(),
    syncedAt: ts('synced_at').notNull().defaultNow(),
  },
  (t) => [
    check('billing_subscription_livemode_check', sql`${t.livemode} = false`),
    foreignKey({
      name: 'billing_subscription_customer_fkey',
      columns: [t.stripeCustomerId],
      foreignColumns: [billingCustomer.stripeCustomerId],
    }).onDelete('restrict'),
    index('billing_subscription_user_idx').on(t.userId),
  ],
);

/** Projection of a Stripe invoice, amounts in the currency's minor unit (BIL-19). */
export const billingInvoice = pgTable(
  'billing_invoice',
  {
    stripeInvoiceId: text('stripe_invoice_id').primaryKey(),
    stripeSubscriptionId: text('stripe_subscription_id'),
    userId: text('user_id').notNull(),
    status: text('status'),
    amountDue: bigint('amount_due', { mode: 'number' }).notNull(),
    amountPaid: bigint('amount_paid', { mode: 'number' }).notNull(),
    currency: text('currency').notNull(),
    livemode: testMode(),
    syncTicket: bigint('sync_ticket', { mode: 'bigint' }).notNull(),
    syncedAt: ts('synced_at').notNull().defaultNow(),
  },
  (t) => [
    check('billing_invoice_livemode_check', sql`${t.livemode} = false`),
    index('billing_invoice_user_idx').on(t.userId),
  ],
);

/** A verified Stripe event: identity and processing state only, never its payload (BIL-31, BIL-79). */
export const billingEvent = pgTable(
  'billing_event',
  {
    stripeEventId: text('stripe_event_id').primaryKey(),
    type: text('type').notNull(),
    objectId: text('object_id'),
    livemode: testMode(),
    stripeCreatedAt: ts('stripe_created_at').notNull(),
    receivedAt: ts('received_at').notNull().defaultNow(),
    claimedAt: ts('claimed_at'),
    attempts: integer('attempts').notNull().default(0),
    lastAttemptAt: ts('last_attempt_at'),
    lastError: text('last_error'),
    processedAt: ts('processed_at'),
    outcome: text('outcome'),
  },
  (t) => [
    check('billing_event_livemode_check', sql`${t.livemode} = false`),
    index('billing_event_unprocessed_idx')
      .on(t.lastAttemptAt)
      .where(sql`processed_at is null`),
  ],
);

function ts(name: string) {
  return timestamp(name, { withTimezone: true });
}

/** Every row is test mode while payments are (BIL-30). */
function testMode() {
  return boolean('livemode').notNull().default(false);
}
