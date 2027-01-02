import { pgTable, text, timestamp } from 'drizzle-orm/pg-core';

import { user } from './auth.table.js';

/**
 * A row means that the account is closed; reopening it removes the row. A table of ours, apart from
 * those the sign-in library declares and its generator writes.
 */
export const accountClosure = pgTable('account_closure', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  closedAt: timestamp('closed_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  /** When the first claim for erasure was made. Never cleared: from then on nothing restores. */
  erasureStartedAt: timestamp('erasure_started_at', { withTimezone: true }),
  /** When the account was last handed out for erasure. */
  erasureTriedAt: timestamp('erasure_tried_at', { withTimezone: true }),
});
