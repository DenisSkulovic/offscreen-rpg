import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  integer,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { usageAccount } from './account.table.js';
import {
  bytes,
  LIMIT_CHANGES,
  micro,
  MODES,
  oneOf,
  scopePart,
  scopeShape,
  ts,
  WINDOWS,
} from './column.table.js';
import { usageOperation } from './operation.table.js';

/**
 * One limit: a mode, the platform (no account) or one account, a consumption scope (each part
 * absent is wider) and a window. Its identity is permanent: retiring sets `retiredAt`.
 */
export const usageLimit = pgTable(
  'usage_limit',
  {
    id: uuid('id').primaryKey(),
    mode: text('mode', { enum: MODES }).notNull(),
    // No index of its own: Usage deletes no account, and every read names the mode first.
    accountId: uuid('account_id').references(() => usageAccount.id),
    source: text('source'),
    provider: text('provider'),
    item: text('item'),
    window: text('window', { enum: WINDOWS }).notNull(),
    /** Whole minutes of an `elapsed` window; null for every other window. */
    durationMinutes: integer('duration_minutes'),
    amountMicrousd: micro('amount_microusd').notNull(),
    version: integer('version').notNull(),
    retiredAt: ts('retired_at'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('usage_limit_scope_unique')
      .on(
        t.mode,
        t.accountId,
        t.source,
        t.provider,
        t.item,
        t.window,
        t.durationMinutes,
      )
      .nullsNotDistinct(),
    check('usage_limit_mode_check', oneOf('mode', MODES)),
    check('usage_limit_window_check', oneOf('window', WINDOWS)),
    check('usage_limit_shape_check', scopeShape),
    check('usage_limit_source_check', scopePart('source')),
    check('usage_limit_provider_check', scopePart('provider')),
    check('usage_limit_item_check', scopePart('item')),
    check(
      'usage_limit_duration_check',
      sql`(${t.window} = 'elapsed') = (${t.durationMinutes} is not null) and (${t.durationMinutes} is null or ${t.durationMinutes} between 60 and 527040)`,
    ),
    check(
      'usage_limit_elapsed_payer_check',
      sql`${t.window} <> 'elapsed' or ${t.accountId} is not null`,
    ),
    check('usage_limit_amount_check', sql`${t.amountMicrousd} >= 0`),
    check('usage_limit_version_check', sql`${t.version} > 0`),
  ],
);

/** Append-only record of every limit change. */
export const usageLimitChange = pgTable(
  'usage_limit_change',
  {
    /** The caller's idempotency key for the change. */
    changeId: uuid('change_id').notNull(),
    limitId: uuid('limit_id')
      .notNull()
      .references(() => usageLimit.id),
    version: integer('version').notNull(),
    kind: text('kind', { enum: LIMIT_CHANGES }).notNull(),
    previousMicrousd: micro('previous_microusd'),
    /** The new amount; none for a retirement. */
    amountMicrousd: micro('amount_microusd'),
    operatorId: text('operator_id').notNull(),
    reason: text('reason').notNull(),
    changedAt: ts('changed_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.limitId, t.version] }),
    unique('usage_limit_change_change_unique').on(t.changeId),
    check('usage_limit_change_kind_check', oneOf('kind', LIMIT_CHANGES)),
    check(
      'usage_limit_change_amount_check',
      sql`(${t.kind} = 'set') = (${t.amountMicrousd} is not null)`,
    ),
    check('usage_limit_change_operator_check', bytes('operator_id')),
    check('usage_limit_change_reason_check', bytes('reason', 1024)),
  ],
);

/** One elapsed window of one limit and the account's settled money attributed to it. */
export const usageLimitWindow = pgTable(
  'usage_limit_window',
  {
    limitId: uuid('limit_id')
      .notNull()
      .references(() => usageLimit.id),
    startsAt: ts('starts_at').notNull(),
    endsAt: ts('ends_at').notNull(),
    settledMicrousd: micro('settled_microusd').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.limitId, t.startsAt] }),
    check('usage_limit_window_span_check', sql`${t.endsAt} > ${t.startsAt}`),
    check('usage_limit_window_amount_check', sql`${t.settledMicrousd} >= 0`),
  ],
);

/** The window of every applicable elapsed limit an operation was counted in, recorded at admission. Append-only. */
export const usageOperationWindow = pgTable(
  'usage_operation_window',
  {
    operationId: uuid('operation_id')
      .notNull()
      .references(() => usageOperation.id),
    limitId: uuid('limit_id').notNull(),
    startsAt: ts('starts_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.operationId, t.limitId] }),
    // No index: Usage deletes no window, and no operation is looked up by one.
    foreignKey({
      name: 'usage_operation_window_window_fk',
      columns: [t.limitId, t.startsAt],
      foreignColumns: [usageLimitWindow.limitId, usageLimitWindow.startsAt],
    }),
  ],
);
