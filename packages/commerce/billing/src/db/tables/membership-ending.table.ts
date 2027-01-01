import { sql } from 'drizzle-orm';
import { pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { ts } from './column.table.js';

/**
 * An order to end an account's membership (BIL-205). It is unfinished until Stripe confirms that
 * nothing is charged by itself any more; an account has at most one such order (BIL-206).
 */
export const billingMembershipEnding = pgTable(
  'billing_membership_ending',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id').notNull(),
    orderedAt: ts('ordered_at').notNull().defaultNow(),
    /** When it was last carried out, finished or not (BIL-212). */
    attemptedAt: ts('attempted_at'),
    finishedAt: ts('finished_at'),
  },
  (t) => [
    uniqueIndex('billing_membership_ending_unfinished_key')
      .on(t.userId)
      .where(sql`finished_at IS NULL`),
  ],
);
