import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  pgTable,
  text,
} from 'drizzle-orm/pg-core';
import { testMode, ts } from './column.table.js';
import { billingCustomer } from './customer.table.js';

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
    index('billing_subscription_stripe_customer_id_idx').on(t.stripeCustomerId),
  ],
);
