import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { bytes, ts } from './column.table.js';

/** A user's paying account. */
export const usageAccount = pgTable(
  'usage_account',
  {
    id: uuid('id').primaryKey(),
    userId: text('user_id').notNull().unique('usage_account_user_unique'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  () => [check('usage_account_user_check', bytes('user_id'))],
);

/**
 * Append-only record of every freeze and unfreeze, of one account or, with no account, of the
 * platform. A subject's latest version is its state; with no record it is not frozen.
 */
export const usageFreezeChange = pgTable(
  'usage_freeze_change',
  {
    /** The caller's idempotency key for the change. */
    changeId: uuid('change_id').primaryKey(),
    accountId: uuid('account_id').references(() => usageAccount.id),
    version: integer('version').notNull(),
    frozen: boolean('frozen').notNull(),
    operatorId: text('operator_id').notNull(),
    reason: text('reason').notNull(),
    changedAt: ts('changed_at').notNull().defaultNow(),
  },
  (t) => [
    unique('usage_freeze_change_version_unique')
      .on(t.accountId, t.version)
      .nullsNotDistinct(),
    check('usage_freeze_change_version_check', sql`${t.version} > 0`),
    check('usage_freeze_change_operator_check', bytes('operator_id')),
    check('usage_freeze_change_reason_check', bytes('reason', 1024)),
  ],
);
