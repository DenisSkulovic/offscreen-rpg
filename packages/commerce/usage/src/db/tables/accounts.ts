import { boolean, check, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { bytes, ts } from './columns.js';

/** A user's paying account. */
export const usageAccount = pgTable(
  'usage_account',
  {
    id: uuid('id').primaryKey(),
    userId: text('user_id').notNull().unique('usage_account_user_unique'),
    enabled: boolean('enabled').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  () => [check('usage_account_user_check', bytes('user_id'))],
);
