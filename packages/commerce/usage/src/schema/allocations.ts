import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  timestamp,
  jsonb,
  check,
  foreignKey,
  index,
  primaryKey,
  unique,
  customType,
  type PgColumn,
} from 'drizzle-orm/pg-core';
import { storytellerAttempt } from '@offscreen/story-persistence/storyteller';
import { inferenceAttempt, inferenceOperation } from './operations.js';

const opaqueUtf8Bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
  toDriver(value: Buffer): Buffer {
    return value;
  },
  fromDriver(value: Buffer): Buffer {
    return value;
  },
});

function opaqueByteaColumn(name: string) {
  return opaqueUtf8Bytea(name);
}

const sha256Pattern = (column: PgColumn) =>
  sql`${column} ~ '^[a-f0-9]{64}$'`;

const nonnegativeBigint = (column: PgColumn) => sql`${column} >= 0`;

const revisionRange = (column: PgColumn) =>
  sql`${column} BETWEEN 1 AND 1000000`;

const opaqueBounded = (column: PgColumn) =>
  sql`octet_length(${column}) BETWEEN 1 AND 256`;

const policyIdPattern = (column: PgColumn) =>
  sql`${column} ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'`;

const budgetScopeValidation = (scope: PgColumn, scopeKey: PgColumn) => sql`
  (
    (${scope} = 'platform' AND ${scopeKey} = 'platform')
    OR (
      ${scope} IN ('account', 'story')
      AND ${scopeKey} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    )
  )
`;

const usageMetricValidation = (metric: PgColumn) => sql`
  ${metric} IN (
    'requests',
    'input_tokens',
    'generated_tokens',
    'microusd',
    'background_jobs'
  )
`;

const usageUnitValidation = (unit: PgColumn) => sql`
  ${unit} IN ('count', 'token', 'microusd', 'job')
`;

const usageMetricUnitPair = (metric: PgColumn, unit: PgColumn) => sql`
  (
    (${metric} = 'requests' AND ${unit} = 'count')
    OR (${metric} = 'input_tokens' AND ${unit} = 'token')
    OR (${metric} = 'generated_tokens' AND ${unit} = 'token')
    OR (${metric} = 'microusd' AND ${unit} = 'microusd')
    OR (${metric} = 'background_jobs' AND ${unit} = 'job')
  )
`;

export const inferenceOperationWindow = pgTable(
  'inference_operation_window',
  {
    operationId: uuid('operation_id')
      .notNull()
      .references(() => inferenceOperation.id, { onDelete: 'restrict' }),
    scope: text('scope')
      .notNull()
      .$type<'platform' | 'account' | 'story'>(),
    scopeKey: text('scope_key').notNull(),
    budgetId: text('budget_id').notNull(),
    definitionRevision: integer('definition_revision').notNull(),
    metric: text('metric')
      .notNull()
      .$type<
        | 'requests'
        | 'input_tokens'
        | 'generated_tokens'
        | 'microusd'
        | 'background_jobs'
      >(),
    metricVersion: integer('metric_version').notNull().default(1),
    unit: text('unit')
      .notNull()
      .$type<'count' | 'token' | 'microusd' | 'job'>(),
    definition: jsonb('definition').notNull().$type<unknown>(),
    definitionHash: text('definition_hash').notNull(),
    envelopeQuantity: bigint('envelope_quantity', { mode: 'bigint' }).notNull(),
    unallocatedQuantity: bigint('unallocated_quantity', {
      mode: 'bigint',
    }).notNull(),
    pendingQuantity: bigint('pending_quantity', { mode: 'bigint' }).notNull(),
    actualQuantity: bigint('actual_quantity', { mode: 'bigint' }).notNull(),
    releasedQuantity: bigint('released_quantity', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    revision: integer('revision').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'inference_operation_window_pkey',
      columns: [t.operationId, t.scope, t.scopeKey, t.budgetId],
    }),
    check(
      'inference_operation_window_scope',
      sql`${t.scope} IN ('platform', 'account', 'story')`,
    ),
    check(
      'inference_operation_window_scope_key',
      budgetScopeValidation(t.scope, t.scopeKey),
    ),
    check('inference_operation_window_budget_id', policyIdPattern(t.budgetId)),
    check(
      'inference_operation_window_definition_revision',
      revisionRange(t.definitionRevision),
    ),
    check('inference_operation_window_metric', usageMetricValidation(t.metric)),
    check(
      'inference_operation_window_metric_version',
      sql`${t.metricVersion} = 1`,
    ),
    check('inference_operation_window_unit', usageUnitValidation(t.unit)),
    check(
      'inference_operation_window_metric_unit',
      usageMetricUnitPair(t.metric, t.unit),
    ),
    check(
      'inference_operation_window_definition',
      sql`jsonb_typeof(${t.definition}) = 'object'`,
    ),
    check(
      'inference_operation_window_definition_hash',
      sha256Pattern(t.definitionHash),
    ),
    check(
      'inference_operation_window_envelope_quantity',
      nonnegativeBigint(t.envelopeQuantity),
    ),
    check(
      'inference_operation_window_unallocated_quantity',
      nonnegativeBigint(t.unallocatedQuantity),
    ),
    check(
      'inference_operation_window_pending_quantity',
      nonnegativeBigint(t.pendingQuantity),
    ),
    check(
      'inference_operation_window_actual_quantity',
      nonnegativeBigint(t.actualQuantity),
    ),
    check(
      'inference_operation_window_released_quantity',
      nonnegativeBigint(t.releasedQuantity),
    ),
    check('inference_operation_window_revision', revisionRange(t.revision)),
  ],
);

export const inferenceUsageAllocation = pgTable(
  'inference_usage_allocation',
  {
    attemptId: uuid('attempt_id')
      .notNull()
      .references(() => inferenceAttempt.id, { onDelete: 'restrict' }),
    scope: text('scope')
      .notNull()
      .$type<'platform' | 'account' | 'story'>(),
    scopeKey: text('scope_key').notNull(),
    budgetId: text('budget_id').notNull(),
    operationId: uuid('operation_id').notNull(),
    definitionRevision: integer('definition_revision').notNull(),
    metric: text('metric')
      .notNull()
      .$type<
        | 'requests'
        | 'input_tokens'
        | 'generated_tokens'
        | 'microusd'
        | 'background_jobs'
      >(),
    metricVersion: integer('metric_version').notNull().default(1),
    unit: text('unit')
      .notNull()
      .$type<'count' | 'token' | 'microusd' | 'job'>(),
    reservedQuantity: bigint('reserved_quantity', { mode: 'bigint' }).notNull(),
    actualQuantity: bigint('actual_quantity', { mode: 'bigint' }),
    state: text('state')
      .notNull()
      .$type<
        'reserved' | 'dispatched' | 'uncertain' | 'settled' | 'unsent'
      >(),
    dispatchAt: timestamp('dispatch_at', { withTimezone: true, precision: 3 }),
    settledAt: timestamp('settled_at', { withTimezone: true, precision: 3 }),
  },
  (t) => [
    primaryKey({
      name: 'inference_usage_allocation_pkey',
      columns: [t.attemptId, t.scope, t.scopeKey, t.budgetId],
    }),
    foreignKey({
      name: 'inference_usage_allocation_window_fk',
      columns: [t.operationId, t.scope, t.scopeKey, t.budgetId],
      foreignColumns: [
        inferenceOperationWindow.operationId,
        inferenceOperationWindow.scope,
        inferenceOperationWindow.scopeKey,
        inferenceOperationWindow.budgetId,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'inference_usage_allocation_attempt_operation_fk',
      columns: [t.attemptId, t.operationId],
      foreignColumns: [inferenceAttempt.id, inferenceAttempt.operationId],
    }).onDelete('restrict'),
    index('inference_usage_allocation_scope_dispatch').on(
      t.scope,
      t.scopeKey,
      t.budgetId,
      t.dispatchAt,
    ),
    index('inference_usage_allocation_attempt_operation').on(
      t.attemptId,
      t.operationId,
    ),
    check(
      'inference_usage_allocation_scope',
      sql`${t.scope} IN ('platform', 'account', 'story')`,
    ),
    check(
      'inference_usage_allocation_scope_key',
      budgetScopeValidation(t.scope, t.scopeKey),
    ),
    check('inference_usage_allocation_budget_id', policyIdPattern(t.budgetId)),
    check(
      'inference_usage_allocation_definition_revision',
      revisionRange(t.definitionRevision),
    ),
    check('inference_usage_allocation_metric', usageMetricValidation(t.metric)),
    check(
      'inference_usage_allocation_metric_version',
      sql`${t.metricVersion} = 1`,
    ),
    check('inference_usage_allocation_unit', usageUnitValidation(t.unit)),
    check(
      'inference_usage_allocation_metric_unit',
      usageMetricUnitPair(t.metric, t.unit),
    ),
    check(
      'inference_usage_allocation_reserved_quantity',
      nonnegativeBigint(t.reservedQuantity),
    ),
    check(
      'inference_usage_allocation_actual_nonnegative',
      sql`${t.actualQuantity} IS NULL OR ${t.actualQuantity} >= 0`,
    ),
    check(
      'inference_usage_allocation_state',
      sql`${t.state} IN ('reserved', 'dispatched', 'uncertain', 'settled', 'unsent')`,
    ),
    check(
      'inference_usage_allocation_reserved',
      sql`
        (${t.state} <> 'reserved')
        OR (
          ${t.dispatchAt} IS NULL
          AND ${t.settledAt} IS NULL
          AND ${t.actualQuantity} IS NULL
        )
      `,
    ),
    check(
      'inference_usage_allocation_dispatched',
      sql`
        (${t.state} NOT IN ('dispatched', 'uncertain'))
        OR (
          ${t.dispatchAt} IS NOT NULL
          AND ${t.settledAt} IS NULL
          AND ${t.actualQuantity} IS NULL
        )
      `,
    ),
    check(
      'inference_usage_allocation_unsent',
      sql`
        (${t.state} <> 'unsent')
        OR (
          ${t.dispatchAt} IS NULL
          AND ${t.settledAt} IS NOT NULL
          AND ${t.actualQuantity} = 0
        )
      `,
    ),
    check(
      'inference_usage_allocation_settled',
      sql`
        (${t.state} <> 'settled')
        OR (
          ${t.dispatchAt} IS NOT NULL
          AND ${t.settledAt} IS NOT NULL
          AND ${t.actualQuantity} IS NOT NULL
        )
      `,
    ),
  ],
);

export const inferenceGenerationClaim = pgTable(
  'inference_generation_claim',
  {
    issuerNamespace: text('issuer_namespace').notNull(),
    externalGenerationId: opaqueByteaColumn('external_generation_id').notNull(),
    legacyAttemptId: uuid('legacy_attempt_id').references(
      () => storytellerAttempt.id,
      { onDelete: 'restrict' },
    ),
    attemptId: uuid('attempt_id').references(() => inferenceAttempt.id, {
      onDelete: 'restrict',
    }),
    observedAt: timestamp('observed_at', {
      withTimezone: true,
      precision: 3,
    }).notNull(),
    provenance: jsonb('provenance').notNull().$type<unknown>(),
    correlationHash: text('correlation_hash').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'inference_generation_claim_pkey',
      columns: [t.issuerNamespace, t.externalGenerationId],
    }),
    unique('inference_generation_claim_legacy_attempt').on(t.legacyAttemptId),
    unique('inference_generation_claim_attempt').on(t.attemptId),
    check(
      'inference_generation_claim_issuer_namespace',
      policyIdPattern(t.issuerNamespace),
    ),
    check(
      'inference_generation_claim_external_generation_id',
      opaqueBounded(t.externalGenerationId),
    ),
    check(
      'inference_generation_claim_owner_xor',
      sql`
        (
          ${t.legacyAttemptId} IS NOT NULL
          AND ${t.attemptId} IS NULL
        )
        OR (
          ${t.legacyAttemptId} IS NULL
          AND ${t.attemptId} IS NOT NULL
        )
      `,
    ),
    check(
      'inference_generation_claim_provenance',
      sql`jsonb_typeof(${t.provenance}) = 'object'`,
    ),
    check(
      'inference_generation_claim_correlation_hash',
      sha256Pattern(t.correlationHash),
    ),
  ],
);