import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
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
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

/*
 * Usage's tables. The CHECKs hold shape and bounds; transitions belong to the code in
 * src/ under the finance lock. Foreign keys restrict, so nothing that money depends on
 * can be removed. Migration 0019 revokes DELETE on every table, and UPDATE on the
 * append-only ones, from the runtime role.
 */

const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });
const micro = (name: string) => bigint(name, { mode: 'bigint' });
const bytes = (column: string, max = 256) =>
  sql`octet_length(${sql.identifier(column)}) between 1 and ${sql.raw(String(max))}`;
const oneOf = (column: string, values: readonly string[]) =>
  sql`${sql.identifier(column)} in (${sql.raw(values.map((v) => `'${v}'`).join(', '))})`;

export const MODES = ['scripted', 'live'] as const;
export const WINDOWS = ['lifetime', 'day'] as const;
export const ATTEMPT_STATES = [
  'reserved',
  'authorized',
  'settled',
  'released',
] as const;
export const FLAGS = [
  'unknown_outcome',
  'overrun',
  'effect_conflict',
  'amount_conflict',
] as const;
export const SETTLEMENT_KINDS = ['charged', 'not_charged', 'unknown'] as const;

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

/** One limit: a mode, the platform (no account) or one account, and a window. */
export const usageLimit = pgTable(
  'usage_limit',
  {
    id: uuid('id').primaryKey(),
    mode: text('mode', { enum: MODES }).notNull(),
    accountId: uuid('account_id').references(() => usageAccount.id),
    window: text('window', { enum: WINDOWS }).notNull(),
    amountMicrousd: micro('amount_microusd').notNull(),
    version: integer('version').notNull(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('usage_limit_scope_unique')
      .on(t.mode, t.accountId, t.window)
      .nullsNotDistinct(),
    check('usage_limit_mode_check', oneOf('mode', MODES)),
    check('usage_limit_window_check', oneOf('window', WINDOWS)),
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
    previousMicrousd: micro('previous_microusd'),
    amountMicrousd: micro('amount_microusd').notNull(),
    operatorId: text('operator_id').notNull(),
    reason: text('reason').notNull(),
    changedAt: ts('changed_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.limitId, t.version] }),
    unique('usage_limit_change_change_unique').on(t.changeId),
    check('usage_limit_change_operator_check', bytes('operator_id')),
    check('usage_limit_change_reason_check', bytes('reason', 1024)),
  ],
);

/**
 * Running totals per mode, scope (no account for the platform) and day (none for
 * lifetime). Held amounts live on the lifetime row only.
 */
export const usageTotal = pgTable(
  'usage_total',
  {
    mode: text('mode', { enum: MODES }).notNull(),
    accountId: uuid('account_id').references(() => usageAccount.id),
    day: date('day', { mode: 'string' }),
    settledMicrousd: micro('settled_microusd').notNull(),
    heldMicrousd: micro('held_microusd').notNull(),
  },
  (t) => [
    unique('usage_total_scope_unique')
      .on(t.mode, t.accountId, t.day)
      .nullsNotDistinct(),
    check('usage_total_mode_check', oneOf('mode', MODES)),
    check(
      'usage_total_amounts_check',
      sql`${t.settledMicrousd} >= 0 and ${t.heldMicrousd} >= 0 and (${t.day} is null or ${t.heldMicrousd} = 0)`,
    ),
  ],
);

/** One task's pre-authorization: its cap is held until it is settled or released. */
export const usageOperation = pgTable(
  'usage_operation',
  {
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
    storyId: text('story_id'),
    execution: text('execution'),
    openedAt: ts('opened_at').notNull().defaultNow(),
    openedDay: date('opened_day', { mode: 'string' }).notNull(),
    closedAt: ts('closed_at'),
    outcome: text('outcome', { enum: ['delivered', 'failed'] }),
    settledMicrousd: micro('settled_microusd').notNull(),
    reservedMicrousd: micro('reserved_microusd').notNull(),
    attemptCount: integer('attempt_count').notNull(),
  },
  (t) => [
    index('usage_operation_account_idx').on(t.accountId, t.openedDay),
    index('usage_operation_open_idx')
      .on(t.mode)
      .where(sql`closed_at is null`),
    check('usage_operation_mode_check', oneOf('mode', MODES)),
    check('usage_operation_task_check', bytes('task_key')),
    check('usage_operation_actor_check', bytes('actor_id')),
    check('usage_operation_purpose_check', bytes('purpose')),
    check(
      'usage_operation_story_check',
      sql`${t.storyId} is null or ${bytes('story_id')}`,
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
      sql`(${t.closedAt} is null) = (${t.outcome} is null) and (${t.outcome} is null or ${oneOf('outcome', ['delivered', 'failed'])})`,
    ),
    check(
      'usage_operation_amounts_check',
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
    amountMicrousd: micro('amount_microusd').notNull(),
    state: text('state', { enum: ATTEMPT_STATES }).notNull(),
    effectId: text('effect_id'),
    costUsd: numeric('cost_usd'),
    costMicrousd: micro('cost_microusd'),
    measurements: jsonb('measurements').$type<Record<string, number>>(),
    createdAt: ts('created_at').notNull().defaultNow(),
    authorizedAt: ts('authorized_at'),
    endedAt: ts('ended_at'),
  },
  (t) => [
    unique('usage_attempt_key_unique').on(t.operationId, t.attemptKey),
    index('usage_attempt_authorized_idx')
      .on(t.operationId)
      .where(sql`state = 'authorized'`),
    unique('usage_attempt_effect_unique').on(t.provider, t.effectId),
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
      sql`(${t.state} = 'settled') = (${t.costMicrousd} is not null) and (${t.costUsd} is null) = (${t.costMicrousd} is null)`,
    ),
  ],
);

/** Append-only: every report about an attempt's outcome, accepted or conflicting. */
export const usageSettlement = pgTable(
  'usage_settlement',
  {
    id: uuid('id').primaryKey(),
    attemptId: uuid('attempt_id')
      .notNull()
      .references(() => usageAttempt.id),
    kind: text('kind').notNull(),
    effectId: text('effect_id'),
    costUsd: numeric('cost_usd'),
    measurements: jsonb('measurements').$type<Record<string, number>>(),
    reporter: text('reporter').notNull(),
    reason: text('reason'),
    recordedAt: ts('recorded_at').notNull().defaultNow(),
  },
  (t) => [
    index('usage_settlement_attempt_idx').on(t.attemptId),
    check('usage_settlement_kind_check', oneOf('kind', SETTLEMENT_KINDS)),
    check('usage_settlement_reporter_check', bytes('reporter')),
    check(
      'usage_settlement_reason_check',
      sql`${t.reason} is null or ${bytes('reason', 1024)}`,
    ),
  ],
);

/** A question about one attempt, open until it is resolved by settlement or an operator. */
export const usageFlag = pgTable(
  'usage_flag',
  {
    attemptId: uuid('attempt_id').notNull(),
    kind: text('kind').notNull(),
    raisedAt: ts('raised_at').notNull().defaultNow(),
    resolvedAt: ts('resolved_at'),
    resolvedBy: text('resolved_by'),
    reason: text('reason'),
  },
  (t) => [
    primaryKey({ columns: [t.attemptId, t.kind] }),
    foreignKey({
      name: 'usage_flag_attempt_fk',
      columns: [t.attemptId],
      foreignColumns: [usageAttempt.id],
    }),
    check('usage_flag_kind_check', oneOf('kind', FLAGS)),
    check(
      'usage_flag_resolution_check',
      sql`(${t.resolvedAt} is null) = (${t.resolvedBy} is null)`,
    ),
  ],
);
