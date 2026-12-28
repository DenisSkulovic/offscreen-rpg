import { sql } from 'drizzle-orm';
import { bigint, check, index, pgTable, text } from 'drizzle-orm/pg-core';
import { testMode, ts } from './column.table.js';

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
