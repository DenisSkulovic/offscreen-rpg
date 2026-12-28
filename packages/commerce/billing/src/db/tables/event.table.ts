import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text } from 'drizzle-orm/pg-core';
import { testMode, ts } from './column.table.js';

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
