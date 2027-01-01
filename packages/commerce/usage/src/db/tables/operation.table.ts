import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { AnyPgColumn, PgTableExtraConfigValue } from 'drizzle-orm/pg-core';

import { usageAccount } from './account.table.js';
import {
  bytes,
  CLOSING_OUTCOMES,
  COST_BASES,
  ATTEMPT_STATES,
  micro,
  MODES,
  oneOf,
  ts,
} from './column.table.js';

const operationColumns = {
  id: uuid('id').primaryKey(),
  taskKey: text('task_key').notNull().unique('usage_operation_task_unique'),
  mode: text('mode', { enum: MODES }).notNull(),
  accountId: uuid('account_id')
    .notNull()
    .references(() => usageAccount.id),
  capMicrousd: micro('cap_microusd').notNull(),
  maxAttempts: integer('max_attempts').notNull(),
  deadline: ts('deadline').notNull(),
  actorId: text('actor_id').notNull(),
  purpose: text('purpose').notNull(),
  subjectId: text('subject_id'),
  execution: text('execution'),
  /** The admission time, read once after the finance lock is held. */
  openedAt: ts('opened_at').notNull(),
  openedDay: date('opened_day', { mode: 'string' }).notNull(),
  closedAt: ts('closed_at'),
  outcome: text('outcome', { enum: CLOSING_OUTCOMES }),
  attemptCount: integer('attempt_count').notNull(),
};

/** The operations as the program names them: every statement of Usage is built from this one. */
export const usageOperation = pgTable(
  'usage_operation',
  operationColumns,
  operationRules,
);

/**
 * The table as the database holds it, which the migrations are generated from and other packages
 * refer to. It has the column that the release before writes and no statement here names; the next
 * release drops it (USG-317, REQUIREMENTS.md, Open questions).
 */
export const storedUsageOperation = pgTable(
  'usage_operation',
  { ...operationColumns, storyId: text('story_id') },
  (t) => [
    ...operationRules(t),
    check(
      'usage_operation_story_check',
      sql`${t.storyId} is null or ${bytes('story_id')}`,
    ),
  ],
);

/** One route of an operation: its share of the cap, held and moved on its own. */
export const usageAllocation = pgTable(
  'usage_allocation',
  {
    operationId: uuid('operation_id')
      .notNull()
      .references(() => usageOperation.id),
    source: text('source').notNull(),
    provider: text('provider').notNull(),
    item: text('item').notNull(),
    capMicrousd: micro('cap_microusd').notNull(),
    settledMicrousd: micro('settled_microusd').notNull(),
    reservedMicrousd: micro('reserved_microusd').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.operationId, t.source, t.provider, t.item] }),
    check('usage_allocation_source_check', bytes('source')),
    check('usage_allocation_provider_check', bytes('provider')),
    check('usage_allocation_item_check', bytes('item')),
    check('usage_allocation_cap_check', sql`${t.capMicrousd} > 0`),
    check(
      'usage_allocation_amounts_check',
      sql`${t.settledMicrousd} >= 0 and ${t.reservedMicrousd} >= 0`,
    ),
  ],
);

/** One provider call inside an operation. */
export const usageAttempt = pgTable(
  'usage_attempt',
  {
    id: uuid('id').primaryKey(),
    operationId: uuid('operation_id')
      .notNull()
      .references(() => usageOperation.id),
    attemptKey: text('attempt_key').notNull(),
    source: text('source').notNull(),
    provider: text('provider').notNull(),
    item: text('item').notNull(),
    /** The upstream execution host, when known before dispatch: evidence, never a limit dimension. */
    host: text('host'),
    amountMicrousd: micro('amount_microusd').notNull(),
    state: text('state', { enum: ATTEMPT_STATES }).notNull(),
    effectId: text('effect_id'),
    costUsd: numeric('cost_usd'),
    costMicrousd: micro('cost_microusd'),
    measurements: jsonb('measurements').$type<Record<string, number>>(),
    costBasis: text('cost_basis', { enum: COST_BASES }),
    /** When an estimate's provider record is next to be read; null: never. */
    reconcileAfter: ts('reconcile_after'),
    createdAt: ts('created_at').notNull().defaultNow(),
    authorizedAt: ts('authorized_at'),
    endedAt: ts('ended_at'),
  },
  (t) => [
    unique('usage_attempt_key_unique').on(t.operationId, t.attemptKey),
    index('usage_attempt_authorized_idx')
      .on(t.operationId)
      .where(sql`state = 'authorized'`),
    index('usage_attempt_reconcile_idx')
      .on(t.reconcileAfter)
      .where(sql`reconcile_after is not null`),
    unique('usage_attempt_effect_unique').on(t.provider, t.effectId),
    // No index of the four columns: an allocation is never deleted, and the unique key that begins
    // with the operation finds its attempts.
    foreignKey({
      name: 'usage_attempt_allocation_fk',
      columns: [t.operationId, t.source, t.provider, t.item],
      foreignColumns: [
        usageAllocation.operationId,
        usageAllocation.source,
        usageAllocation.provider,
        usageAllocation.item,
      ],
    }),
    check(
      'usage_attempt_host_check',
      sql`${t.host} is null or ${bytes('host')}`,
    ),
    check('usage_attempt_key_check', bytes('attempt_key')),
    check('usage_attempt_source_check', bytes('source')),
    check('usage_attempt_provider_check', bytes('provider')),
    check('usage_attempt_item_check', bytes('item')),
    check(
      'usage_attempt_effect_check',
      sql`${t.effectId} is null or ${bytes('effect_id')}`,
    ),
    check('usage_attempt_state_check', oneOf('state', ATTEMPT_STATES)),
    check('usage_attempt_amount_check', sql`${t.amountMicrousd} >= 0`),
    check(
      'usage_attempt_settled_check',
      sql`(${t.state} = 'settled') = (${t.costMicrousd} is not null) and (${t.costUsd} is null) = (${t.costMicrousd} is null) and (${t.costBasis} is null) = (${t.costMicrousd} is null)`,
    ),
    check(
      'usage_attempt_basis_check',
      sql`${t.costBasis} is null or ${oneOf('cost_basis', COST_BASES)}`,
    ),
  ],
);

/** Append-only: the charge of an attempt and its correction (USG-40). */
export const usageSettlement = pgTable(
  'usage_settlement',
  {
    id: uuid('id').primaryKey(),
    attemptId: uuid('attempt_id')
      .notNull()
      .references(() => usageAttempt.id),
    effectId: text('effect_id'),
    costUsd: numeric('cost_usd'),
    basis: text('basis', { enum: COST_BASES }),
    /** Its place (1 the charge, 2 its correction) and what it added; null on an earlier version's report that moved nothing. */
    seq: integer('seq'),
    deltaMicrousd: micro('delta_microusd'),
    measurements: jsonb('measurements').$type<Record<string, number>>(),
    priceList: jsonb('price_list').$type<Record<string, number>>(),
    reporter: text('reporter').notNull(),
    recordedAt: ts('recorded_at').notNull().defaultNow(),
  },
  (t) => [
    unique('usage_settlement_seq_unique').on(t.attemptId, t.seq),
    check(
      'usage_settlement_basis_check',
      sql`(${t.basis} is null) = (${t.costUsd} is null) and (${t.basis} is null or ${oneOf('basis', COST_BASES)})`,
    ),
    check(
      'usage_settlement_seq_check',
      sql`(${t.seq} is null) = (${t.deltaMicrousd} is null) and (${t.seq} is null or (${t.seq} >= 1 and ${t.costUsd} is not null))`,
    ),
    check('usage_settlement_reporter_check', bytes('reporter')),
  ],
);

function operationRules(
  t: Record<keyof typeof operationColumns, AnyPgColumn>,
): PgTableExtraConfigValue[] {
  return [
    index('usage_operation_account_idx').on(t.accountId, t.openedDay),
    // What an account has open of one mode and purpose (USG-289).
    index('usage_operation_account_id_mode_purpose_deadline_idx').on(
      t.accountId,
      t.mode,
      t.purpose,
      t.deadline,
    ),
    // What was spent today, over every account (USG-298).
    index('usage_operation_opened_at_idx').on(t.openedAt),
    check('usage_operation_mode_check', oneOf('mode', MODES)),
    check('usage_operation_task_check', bytes('task_key')),
    check('usage_operation_actor_check', bytes('actor_id')),
    check('usage_operation_purpose_check', bytes('purpose')),
    check(
      'usage_operation_subject_check',
      sql`${t.subjectId} is null or ${bytes('subject_id')}`,
    ),
    check(
      'usage_operation_execution_check',
      sql`${t.execution} is null or ${bytes('execution')}`,
    ),
    check('usage_operation_cap_check', sql`${t.capMicrousd} > 0`),
    check(
      'usage_operation_attempts_check',
      sql`${t.maxAttempts} between 1 and 1000 and ${t.attemptCount} between 0 and ${t.maxAttempts}`,
    ),
    check(
      'usage_operation_close_check',
      sql`(${t.closedAt} is null) = (${t.outcome} is null) and (${t.outcome} is null or ${oneOf('outcome', CLOSING_OUTCOMES)})`,
    ),
  ];
}
