import { sql } from 'drizzle-orm';
import { check, pgTable, text } from 'drizzle-orm/pg-core';
import { testMode, ts } from './column.table.js';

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
