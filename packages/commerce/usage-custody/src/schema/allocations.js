"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inferenceGenerationClaim = exports.inferenceUsageAllocation = exports.inferenceOperationWindow = void 0;
const drizzle_orm_1 = require("drizzle-orm");
const pg_core_1 = require("drizzle-orm/pg-core");
const storyteller_1 = require("@offscreen/story-persistence/storyteller");
const operations_js_1 = require("./operations.js");
const opaqueUtf8Bytea = (0, pg_core_1.customType)({
    dataType() {
        return 'bytea';
    },
    toDriver(value) {
        return value;
    },
    fromDriver(value) {
        return value;
    },
});
function opaqueByteaColumn(name) {
    return opaqueUtf8Bytea(name);
}
const sha256Pattern = (column) => (0, drizzle_orm_1.sql) `${column} ~ '^[a-f0-9]{64}$'`;
const nonnegativeBigint = (column) => (0, drizzle_orm_1.sql) `${column} >= 0`;
const revisionRange = (column) => (0, drizzle_orm_1.sql) `${column} BETWEEN 1 AND 1000000`;
const opaqueBounded = (column) => (0, drizzle_orm_1.sql) `octet_length(${column}) BETWEEN 1 AND 256`;
const policyIdPattern = (column) => (0, drizzle_orm_1.sql) `${column} ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'`;
const budgetScopeValidation = (scope, scopeKey) => (0, drizzle_orm_1.sql) `
  (
    (${scope} = 'platform' AND ${scopeKey} = 'platform')
    OR (
      ${scope} IN ('account', 'story')
      AND ${scopeKey} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    )
  )
`;
const usageMetricValidation = (metric) => (0, drizzle_orm_1.sql) `
  ${metric} IN (
    'requests',
    'input_tokens',
    'generated_tokens',
    'microusd',
    'background_jobs'
  )
`;
const usageUnitValidation = (unit) => (0, drizzle_orm_1.sql) `
  ${unit} IN ('count', 'token', 'microusd', 'job')
`;
const usageMetricUnitPair = (metric, unit) => (0, drizzle_orm_1.sql) `
  (
    (${metric} = 'requests' AND ${unit} = 'count')
    OR (${metric} = 'input_tokens' AND ${unit} = 'token')
    OR (${metric} = 'generated_tokens' AND ${unit} = 'token')
    OR (${metric} = 'microusd' AND ${unit} = 'microusd')
    OR (${metric} = 'background_jobs' AND ${unit} = 'job')
  )
`;
exports.inferenceOperationWindow = (0, pg_core_1.pgTable)('inference_operation_window', {
    operationId: (0, pg_core_1.uuid)('operation_id')
        .notNull()
        .references(() => operations_js_1.inferenceOperation.id, { onDelete: 'restrict' }),
    scope: (0, pg_core_1.text)('scope')
        .notNull()
        .$type(),
    scopeKey: (0, pg_core_1.text)('scope_key').notNull(),
    budgetId: (0, pg_core_1.text)('budget_id').notNull(),
    definitionRevision: (0, pg_core_1.integer)('definition_revision').notNull(),
    metric: (0, pg_core_1.text)('metric')
        .notNull()
        .$type(),
    metricVersion: (0, pg_core_1.integer)('metric_version').notNull().default(1),
    unit: (0, pg_core_1.text)('unit')
        .notNull()
        .$type(),
    definition: (0, pg_core_1.jsonb)('definition').notNull().$type(),
    definitionHash: (0, pg_core_1.text)('definition_hash').notNull(),
    envelopeQuantity: (0, pg_core_1.bigint)('envelope_quantity', { mode: 'bigint' }).notNull(),
    unallocatedQuantity: (0, pg_core_1.bigint)('unallocated_quantity', {
        mode: 'bigint',
    }).notNull(),
    pendingQuantity: (0, pg_core_1.bigint)('pending_quantity', { mode: 'bigint' }).notNull(),
    actualQuantity: (0, pg_core_1.bigint)('actual_quantity', { mode: 'bigint' }).notNull(),
    releasedQuantity: (0, pg_core_1.bigint)('released_quantity', { mode: 'bigint' })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    revision: (0, pg_core_1.integer)('revision').notNull(),
}, (t) => [
    (0, pg_core_1.primaryKey)({
        name: 'inference_operation_window_pkey',
        columns: [t.operationId, t.scope, t.scopeKey, t.budgetId],
    }),
    (0, pg_core_1.check)('inference_operation_window_scope', (0, drizzle_orm_1.sql) `${t.scope} IN ('platform', 'account', 'story')`),
    (0, pg_core_1.check)('inference_operation_window_scope_key', budgetScopeValidation(t.scope, t.scopeKey)),
    (0, pg_core_1.check)('inference_operation_window_budget_id', policyIdPattern(t.budgetId)),
    (0, pg_core_1.check)('inference_operation_window_definition_revision', revisionRange(t.definitionRevision)),
    (0, pg_core_1.check)('inference_operation_window_metric', usageMetricValidation(t.metric)),
    (0, pg_core_1.check)('inference_operation_window_metric_version', (0, drizzle_orm_1.sql) `${t.metricVersion} = 1`),
    (0, pg_core_1.check)('inference_operation_window_unit', usageUnitValidation(t.unit)),
    (0, pg_core_1.check)('inference_operation_window_metric_unit', usageMetricUnitPair(t.metric, t.unit)),
    (0, pg_core_1.check)('inference_operation_window_definition', (0, drizzle_orm_1.sql) `jsonb_typeof(${t.definition}) = 'object'`),
    (0, pg_core_1.check)('inference_operation_window_definition_hash', sha256Pattern(t.definitionHash)),
    (0, pg_core_1.check)('inference_operation_window_envelope_quantity', nonnegativeBigint(t.envelopeQuantity)),
    (0, pg_core_1.check)('inference_operation_window_unallocated_quantity', nonnegativeBigint(t.unallocatedQuantity)),
    (0, pg_core_1.check)('inference_operation_window_pending_quantity', nonnegativeBigint(t.pendingQuantity)),
    (0, pg_core_1.check)('inference_operation_window_actual_quantity', nonnegativeBigint(t.actualQuantity)),
    (0, pg_core_1.check)('inference_operation_window_released_quantity', nonnegativeBigint(t.releasedQuantity)),
    (0, pg_core_1.check)('inference_operation_window_revision', revisionRange(t.revision)),
]);
exports.inferenceUsageAllocation = (0, pg_core_1.pgTable)('inference_usage_allocation', {
    attemptId: (0, pg_core_1.uuid)('attempt_id')
        .notNull()
        .references(() => operations_js_1.inferenceAttempt.id, { onDelete: 'restrict' }),
    scope: (0, pg_core_1.text)('scope')
        .notNull()
        .$type(),
    scopeKey: (0, pg_core_1.text)('scope_key').notNull(),
    budgetId: (0, pg_core_1.text)('budget_id').notNull(),
    operationId: (0, pg_core_1.uuid)('operation_id').notNull(),
    definitionRevision: (0, pg_core_1.integer)('definition_revision').notNull(),
    metric: (0, pg_core_1.text)('metric')
        .notNull()
        .$type(),
    metricVersion: (0, pg_core_1.integer)('metric_version').notNull().default(1),
    unit: (0, pg_core_1.text)('unit')
        .notNull()
        .$type(),
    reservedQuantity: (0, pg_core_1.bigint)('reserved_quantity', { mode: 'bigint' }).notNull(),
    actualQuantity: (0, pg_core_1.bigint)('actual_quantity', { mode: 'bigint' }),
    state: (0, pg_core_1.text)('state')
        .notNull()
        .$type(),
    dispatchAt: (0, pg_core_1.timestamp)('dispatch_at', { withTimezone: true, precision: 3 }),
    settledAt: (0, pg_core_1.timestamp)('settled_at', { withTimezone: true, precision: 3 }),
}, (t) => [
    (0, pg_core_1.primaryKey)({
        name: 'inference_usage_allocation_pkey',
        columns: [t.attemptId, t.scope, t.scopeKey, t.budgetId],
    }),
    (0, pg_core_1.foreignKey)({
        name: 'inference_usage_allocation_window_fk',
        columns: [t.operationId, t.scope, t.scopeKey, t.budgetId],
        foreignColumns: [
            exports.inferenceOperationWindow.operationId,
            exports.inferenceOperationWindow.scope,
            exports.inferenceOperationWindow.scopeKey,
            exports.inferenceOperationWindow.budgetId,
        ],
    }).onDelete('restrict'),
    (0, pg_core_1.foreignKey)({
        name: 'inference_usage_allocation_attempt_operation_fk',
        columns: [t.attemptId, t.operationId],
        foreignColumns: [operations_js_1.inferenceAttempt.id, operations_js_1.inferenceAttempt.operationId],
    }).onDelete('restrict'),
    (0, pg_core_1.index)('inference_usage_allocation_scope_dispatch').on(t.scope, t.scopeKey, t.budgetId, t.dispatchAt),
    (0, pg_core_1.index)('inference_usage_allocation_attempt_operation').on(t.attemptId, t.operationId),
    (0, pg_core_1.check)('inference_usage_allocation_scope', (0, drizzle_orm_1.sql) `${t.scope} IN ('platform', 'account', 'story')`),
    (0, pg_core_1.check)('inference_usage_allocation_scope_key', budgetScopeValidation(t.scope, t.scopeKey)),
    (0, pg_core_1.check)('inference_usage_allocation_budget_id', policyIdPattern(t.budgetId)),
    (0, pg_core_1.check)('inference_usage_allocation_definition_revision', revisionRange(t.definitionRevision)),
    (0, pg_core_1.check)('inference_usage_allocation_metric', usageMetricValidation(t.metric)),
    (0, pg_core_1.check)('inference_usage_allocation_metric_version', (0, drizzle_orm_1.sql) `${t.metricVersion} = 1`),
    (0, pg_core_1.check)('inference_usage_allocation_unit', usageUnitValidation(t.unit)),
    (0, pg_core_1.check)('inference_usage_allocation_metric_unit', usageMetricUnitPair(t.metric, t.unit)),
    (0, pg_core_1.check)('inference_usage_allocation_reserved_quantity', nonnegativeBigint(t.reservedQuantity)),
    (0, pg_core_1.check)('inference_usage_allocation_actual_nonnegative', (0, drizzle_orm_1.sql) `${t.actualQuantity} IS NULL OR ${t.actualQuantity} >= 0`),
    (0, pg_core_1.check)('inference_usage_allocation_state', (0, drizzle_orm_1.sql) `${t.state} IN ('reserved', 'dispatched', 'uncertain', 'settled', 'unsent')`),
    (0, pg_core_1.check)('inference_usage_allocation_reserved', (0, drizzle_orm_1.sql) `
        (${t.state} <> 'reserved')
        OR (
          ${t.dispatchAt} IS NULL
          AND ${t.settledAt} IS NULL
          AND ${t.actualQuantity} IS NULL
        )
      `),
    (0, pg_core_1.check)('inference_usage_allocation_dispatched', (0, drizzle_orm_1.sql) `
        (${t.state} NOT IN ('dispatched', 'uncertain'))
        OR (
          ${t.dispatchAt} IS NOT NULL
          AND ${t.settledAt} IS NULL
          AND ${t.actualQuantity} IS NULL
        )
      `),
    (0, pg_core_1.check)('inference_usage_allocation_unsent', (0, drizzle_orm_1.sql) `
        (${t.state} <> 'unsent')
        OR (
          ${t.dispatchAt} IS NULL
          AND ${t.settledAt} IS NOT NULL
          AND ${t.actualQuantity} = 0
        )
      `),
    (0, pg_core_1.check)('inference_usage_allocation_settled', (0, drizzle_orm_1.sql) `
        (${t.state} <> 'settled')
        OR (
          ${t.dispatchAt} IS NOT NULL
          AND ${t.settledAt} IS NOT NULL
          AND ${t.actualQuantity} IS NOT NULL
        )
      `),
]);
exports.inferenceGenerationClaim = (0, pg_core_1.pgTable)('inference_generation_claim', {
    issuerNamespace: (0, pg_core_1.text)('issuer_namespace').notNull(),
    externalGenerationId: opaqueByteaColumn('external_generation_id').notNull(),
    legacyAttemptId: (0, pg_core_1.uuid)('legacy_attempt_id').references(() => storyteller_1.storytellerAttempt.id, { onDelete: 'restrict' }),
    attemptId: (0, pg_core_1.uuid)('attempt_id').references(() => operations_js_1.inferenceAttempt.id, {
        onDelete: 'restrict',
    }),
    observedAt: (0, pg_core_1.timestamp)('observed_at', {
        withTimezone: true,
        precision: 3,
    }).notNull(),
    provenance: (0, pg_core_1.jsonb)('provenance').notNull().$type(),
    correlationHash: (0, pg_core_1.text)('correlation_hash').notNull(),
}, (t) => [
    (0, pg_core_1.primaryKey)({
        name: 'inference_generation_claim_pkey',
        columns: [t.issuerNamespace, t.externalGenerationId],
    }),
    (0, pg_core_1.unique)('inference_generation_claim_legacy_attempt').on(t.legacyAttemptId),
    (0, pg_core_1.unique)('inference_generation_claim_attempt').on(t.attemptId),
    (0, pg_core_1.check)('inference_generation_claim_issuer_namespace', policyIdPattern(t.issuerNamespace)),
    (0, pg_core_1.check)('inference_generation_claim_external_generation_id', opaqueBounded(t.externalGenerationId)),
    (0, pg_core_1.check)('inference_generation_claim_owner_xor', (0, drizzle_orm_1.sql) `
        (
          ${t.legacyAttemptId} IS NOT NULL
          AND ${t.attemptId} IS NULL
        )
        OR (
          ${t.legacyAttemptId} IS NULL
          AND ${t.attemptId} IS NOT NULL
        )
      `),
    (0, pg_core_1.check)('inference_generation_claim_provenance', (0, drizzle_orm_1.sql) `jsonb_typeof(${t.provenance}) = 'object'`),
    (0, pg_core_1.check)('inference_generation_claim_correlation_hash', sha256Pattern(t.correlationHash)),
]);
