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
});
