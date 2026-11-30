"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inferenceAttempt = exports.inferenceOperation = void 0;
const drizzle_orm_1 = require("drizzle-orm");
const pg_core_1 = require("drizzle-orm/pg-core");
const storyteller_1 = require("@offscreen/story-persistence/storyteller");
const stories_1 = require("@offscreen/story-persistence/stories");
const authority_js_1 = require("./authority.js");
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
exports.inferenceOperation = (0, pg_core_1.pgTable)('inference_operation', {
    id: (0, pg_core_1.uuid)('id')
        .primaryKey()
        .references(() => authority_js_1.inferenceGrantBinding.operationId, {
        onDelete: 'restrict',
    }),
    accountId: (0, pg_core_1.uuid)('account_id')
        .notNull()
        .references(() => storyteller_1.storytellerFunding.id, { onDelete: 'restrict' }),
    runId: (0, pg_core_1.uuid)('run_id').notNull(),
    ownerId: (0, pg_core_1.text)('owner_id').notNull(),
    grantId: (0, pg_core_1.uuid)('grant_id')
        .notNull()
        .references(() => storyteller_1.storytellerCurrentOwnerGrant.id, {
        onDelete: 'restrict',
    }),
    grantRevision: (0, pg_core_1.integer)('grant_revision').notNull(),
    storyId: (0, pg_core_1.uuid)('story_id').references(() => stories_1.story.id, {
        onDelete: 'restrict',
    }),
    purpose: (0, pg_core_1.text)('purpose').notNull(),
    recipeId: (0, pg_core_1.text)('recipe_id')
        .notNull()
        .$type(),
    namespaceId: (0, pg_core_1.uuid)('namespace_id').notNull(),
    namespaceName: opaqueByteaColumn('namespace_name').notNull(),
    workflowId: opaqueByteaColumn('workflow_id').notNull(),
    runNativeId: opaqueByteaColumn('run_native_id').notNull(),
    workflowType: opaqueByteaColumn('workflow_type').notNull(),
    taskQueue: opaqueByteaColumn('task_queue').notNull(),
    routeId: (0, pg_core_1.text)('route_id').notNull(),
    routeRevision: (0, pg_core_1.integer)('route_revision').notNull(),
    priceVersion: (0, pg_core_1.text)('price_version').notNull(),
    routeHash: (0, pg_core_1.text)('route_hash').notNull(),
    admissionHash: (0, pg_core_1.text)('admission_hash').notNull(),
    planHash: (0, pg_core_1.text)('plan_hash').notNull(),
    plan: (0, pg_core_1.jsonb)('plan').notNull().$type(),
    authorityVector: (0, pg_core_1.jsonb)('authority_vector').notNull().$type(),
    platformId: (0, pg_core_1.uuid)('platform_id')
        .notNull()
        .references(() => storyteller_1.storytellerCurrentPlatformPolicy.id, {
        onDelete: 'restrict',
    }),
    platformRevision: (0, pg_core_1.integer)('platform_revision').notNull(),
    deadline: (0, pg_core_1.timestamp)('deadline', { withTimezone: true, precision: 3 }).notNull(),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true, precision: 3 })
        .notNull()
        .default((0, drizzle_orm_1.sql) `clock_timestamp()`),
    updatedAt: (0, pg_core_1.timestamp)('updated_at', { withTimezone: true, precision: 3 })
        .notNull()
        .default((0, drizzle_orm_1.sql) `clock_timestamp()`),
    state: (0, pg_core_1.text)('state')
        .notNull()
        .$type(),
    revision: (0, pg_core_1.integer)('revision').notNull(),
    laneId: (0, pg_core_1.text)('lane_id')
        .notNull()
        .default('primary')
        .references(() => authority_js_1.inferencePaidLane.id, { onDelete: 'restrict' }),
    admittedAttempts: (0, pg_core_1.integer)('admitted_attempts').notNull().default(0),
    dispatchedRounds: (0, pg_core_1.integer)('dispatched_rounds').notNull().default(0),
    envelopeRequests: (0, pg_core_1.bigint)('envelope_requests', { mode: 'bigint' }).notNull(),
    unallocatedRequests: (0, pg_core_1.bigint)('unallocated_requests', { mode: 'bigint' })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    pendingRequests: (0, pg_core_1.bigint)('pending_requests', { mode: 'bigint' })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    actualRequests: (0, pg_core_1.bigint)('actual_requests', { mode: 'bigint' })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    envelopeInputTokens: (0, pg_core_1.bigint)('envelope_input_tokens', {
        mode: 'bigint',
    }).notNull(),
    unallocatedInputTokens: (0, pg_core_1.bigint)('unallocated_input_tokens', {
        mode: 'bigint',
    })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    pendingInputTokens: (0, pg_core_1.bigint)('pending_input_tokens', { mode: 'bigint' })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    actualInputTokens: (0, pg_core_1.bigint)('actual_input_tokens', { mode: 'bigint' })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    envelopeGeneratedTokens: (0, pg_core_1.bigint)('envelope_generated_tokens', {
        mode: 'bigint',
    }).notNull(),
    unallocatedGeneratedTokens: (0, pg_core_1.bigint)('unallocated_generated_tokens', {
        mode: 'bigint',
    })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    pendingGeneratedTokens: (0, pg_core_1.bigint)('pending_generated_tokens', {
        mode: 'bigint',
    })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    actualGeneratedTokens: (0, pg_core_1.bigint)('actual_generated_tokens', {
        mode: 'bigint',
    })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    envelopeBackgroundJobs: (0, pg_core_1.bigint)('envelope_background_jobs', {
        mode: 'bigint',
    }).notNull(),
    unallocatedBackgroundJobs: (0, pg_core_1.bigint)('unallocated_background_jobs', {
        mode: 'bigint',
    })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    pendingBackgroundJobs: (0, pg_core_1.bigint)('pending_background_jobs', {
        mode: 'bigint',
    })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    actualBackgroundJobs: (0, pg_core_1.bigint)('actual_background_jobs', {
        mode: 'bigint',
    })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    envelopeMicrousd: (0, pg_core_1.bigint)('envelope_microusd', { mode: 'bigint' }).notNull(),
    unallocatedMicrousd: (0, pg_core_1.bigint)('unallocated_microusd', { mode: 'bigint' })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    pendingMicrousd: (0, pg_core_1.bigint)('pending_microusd', { mode: 'bigint' })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    actualMicrousd: (0, pg_core_1.bigint)('actual_microusd', { mode: 'bigint' })
        .notNull()
        .default((0, drizzle_orm_1.sql) `0`),
    closeReceipt: (0, pg_core_1.jsonb)('close_receipt').$type(),
    closeHash: (0, pg_core_1.text)('close_hash'),
    closedAt: (0, pg_core_1.timestamp)('closed_at', { withTimezone: true, precision: 3 }),
}, (t) => [
    (0, pg_core_1.foreignKey)({
        name: 'inference_operation_run_account_fk',
        columns: [t.runId, t.accountId],
        foreignColumns: [storyteller_1.storytellerRun.id, storyteller_1.storytellerRun.accountId],
    }).onDelete('restrict'),
    (0, pg_core_1.unique)('inference_operation_native_tuple').on(t.namespaceId, t.workflowId, t.runNativeId),
    (0, pg_core_1.uniqueIndex)('inference_operation_lane_active')
        .on(t.laneId)
        .where((0, drizzle_orm_1.sql) `${t.state} IN ('open', 'held', 'uncertain')`),
    (0, pg_core_1.index)('inference_operation_account_run_state').on(t.accountId, t.runId, t.state),
    (0, pg_core_1.check)('inference_operation_state', (0, drizzle_orm_1.sql) `${t.state} IN ('open', 'held', 'uncertain', 'closed')`),
    (0, pg_core_1.check)('inference_operation_grant_revision', revisionRange(t.grantRevision)),
    (0, pg_core_1.check)('inference_operation_route_revision', revisionRange(t.routeRevision)),
    (0, pg_core_1.check)('inference_operation_platform_revision', revisionRange(t.platformRevision)),
    (0, pg_core_1.check)('inference_operation_revision', revisionRange(t.revision)),
    (0, pg_core_1.check)('inference_operation_purpose', (0, drizzle_orm_1.sql) `${t.purpose} ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'`),
    (0, pg_core_1.check)('inference_operation_route_id', (0, drizzle_orm_1.sql) `${t.routeId} ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'`),
    (0, pg_core_1.check)('inference_operation_recipe_id', (0, drizzle_orm_1.sql) `${t.recipeId} IN ('direct.v1', 'read-then-result.v1')`),
    (0, pg_core_1.check)('inference_operation_route_hash', sha256Pattern(t.routeHash)),
    (0, pg_core_1.check)('inference_operation_admission_hash', sha256Pattern(t.admissionHash)),
    (0, pg_core_1.check)('inference_operation_plan_hash', sha256Pattern(t.planHash)),
    (0, pg_core_1.check)('inference_operation_plan', (0, drizzle_orm_1.sql) `jsonb_typeof(${t.plan}) = 'object'`),
    (0, pg_core_1.check)('inference_operation_authority_vector', (0, drizzle_orm_1.sql) `
        jsonb_typeof(${t.authorityVector}) = 'object'
        AND ${t.authorityVector} ? 'schemaVersion'
        AND ${t.authorityVector}->>'schemaVersion' = '1'
        AND ${t.authorityVector} ? 'scopes'
        AND jsonb_typeof(${t.authorityVector}->'scopes') = 'array'
        AND ${t.authorityVector} ? 'sourceDigest'
      `),
    (0, pg_core_1.check)('inference_operation_namespace_name', opaqueBounded(t.namespaceName)),
    (0, pg_core_1.check)('inference_operation_workflow_id', opaqueBounded(t.workflowId)),
    (0, pg_core_1.check)('inference_operation_run_native_id', opaqueBounded(t.runNativeId)),
    (0, pg_core_1.check)('inference_operation_workflow_type', opaqueBounded(t.workflowType)),
    (0, pg_core_1.check)('inference_operation_task_queue', opaqueBounded(t.taskQueue)),
    (0, pg_core_1.check)('inference_operation_admitted_attempts', (0, drizzle_orm_1.sql) `${t.admittedAttempts} BETWEEN 0 AND 2`),
    (0, pg_core_1.check)('inference_operation_dispatched_rounds', (0, drizzle_orm_1.sql) `${t.dispatchedRounds} BETWEEN 0 AND 2 AND ${t.dispatchedRounds} <= ${t.admittedAttempts}`),
    (0, pg_core_1.check)('inference_operation_envelope_requests', nonnegativeBigint(t.envelopeRequests)),
    (0, pg_core_1.check)('inference_operation_unallocated_requests', nonnegativeBigint(t.unallocatedRequests)),
    (0, pg_core_1.check)('inference_operation_pending_requests', nonnegativeBigint(t.pendingRequests)),
    (0, pg_core_1.check)('inference_operation_actual_requests', nonnegativeBigint(t.actualRequests)),
    (0, pg_core_1.check)('inference_operation_envelope_input_tokens', nonnegativeBigint(t.envelopeInputTokens)),
    (0, pg_core_1.check)('inference_operation_unallocated_input_tokens', nonnegativeBigint(t.unallocatedInputTokens)),
    (0, pg_core_1.check)('inference_operation_pending_input_tokens', nonnegativeBigint(t.pendingInputTokens)),
    (0, pg_core_1.check)('inference_operation_actual_input_tokens', nonnegativeBigint(t.actualInputTokens)),
    (0, pg_core_1.check)('inference_operation_envelope_generated_tokens', nonnegativeBigint(t.envelopeGeneratedTokens)),
    (0, pg_core_1.check)('inference_operation_unallocated_generated_tokens', nonnegativeBigint(t.unallocatedGeneratedTokens)),
    (0, pg_core_1.check)('inference_operation_pending_generated_tokens', nonnegativeBigint(t.pendingGeneratedTokens)),
    (0, pg_core_1.check)('inference_operation_actual_generated_tokens', nonnegativeBigint(t.actualGeneratedTokens)),
    (0, pg_core_1.check)('inference_operation_envelope_background_jobs', nonnegativeBigint(t.envelopeBackgroundJobs)),
    (0, pg_core_1.check)('inference_operation_unallocated_background_jobs', nonnegativeBigint(t.unallocatedBackgroundJobs)),
    (0, pg_core_1.check)('inference_operation_pending_background_jobs', nonnegativeBigint(t.pendingBackgroundJobs)),
    (0, pg_core_1.check)('inference_operation_actual_background_jobs', nonnegativeBigint(t.actualBackgroundJobs)),
    (0, pg_core_1.check)('inference_operation_envelope_microusd', nonnegativeBigint(t.envelopeMicrousd)),
    (0, pg_core_1.check)('inference_operation_unallocated_microusd', nonnegativeBigint(t.unallocatedMicrousd)),
    (0, pg_core_1.check)('inference_operation_pending_microusd', nonnegativeBigint(t.pendingMicrousd)),
    (0, pg_core_1.check)('inference_operation_actual_microusd', nonnegativeBigint(t.actualMicrousd)),
    (0, pg_core_1.check)('inference_operation_open_envelope', (0, drizzle_orm_1.sql) `
        (${t.state} <> 'open')
        OR (
          ${t.envelopeRequests}::numeric = ${t.actualRequests}::numeric + ${t.unallocatedRequests}::numeric + ${t.pendingRequests}::numeric
          AND ${t.envelopeInputTokens}::numeric = ${t.actualInputTokens}::numeric + ${t.unallocatedInputTokens}::numeric + ${t.pendingInputTokens}::numeric
          AND ${t.envelopeGeneratedTokens}::numeric = ${t.actualGeneratedTokens}::numeric + ${t.unallocatedGeneratedTokens}::numeric + ${t.pendingGeneratedTokens}::numeric
          AND ${t.envelopeBackgroundJobs}::numeric = ${t.actualBackgroundJobs}::numeric + ${t.unallocatedBackgroundJobs}::numeric + ${t.pendingBackgroundJobs}::numeric
          AND ${t.envelopeMicrousd}::numeric = ${t.actualMicrousd}::numeric + ${t.unallocatedMicrousd}::numeric + ${t.pendingMicrousd}::numeric
        )
      `),
    (0, pg_core_1.check)('inference_operation_open_requests', (0, drizzle_orm_1.sql) `
        (${t.state} <> 'open')
        OR (
          ${t.actualRequests} = ${t.dispatchedRounds}
          AND ${t.pendingRequests} IN (0, 1)
        )
      `),
    (0, pg_core_1.check)('inference_operation_closed', (0, drizzle_orm_1.sql) `
        (${t.state} = 'closed') = (
          ${t.closeReceipt} IS NOT NULL
          AND ${t.closeHash} IS NOT NULL
          AND ${t.closedAt} IS NOT NULL
          AND jsonb_typeof(${t.closeReceipt}) = 'object'
          AND ${t.closeHash} ~ '^[a-f0-9]{64}$'
          AND ${t.unallocatedRequests} = 0
          AND ${t.pendingRequests} = 0
          AND ${t.unallocatedInputTokens} = 0
          AND ${t.pendingInputTokens} = 0
          AND ${t.unallocatedGeneratedTokens} = 0
          AND ${t.pendingGeneratedTokens} = 0
          AND ${t.unallocatedBackgroundJobs} = 0
          AND ${t.pendingBackgroundJobs} = 0
          AND ${t.unallocatedMicrousd} = 0
          AND ${t.pendingMicrousd} = 0
        )
      `),
]);
exports.inferenceAttempt = (0, pg_core_1.pgTable)('inference_attempt', {
    id: (0, pg_core_1.uuid)('id').primaryKey(),
    operationId: (0, pg_core_1.uuid)('operation_id')
        .notNull()
        .references(() => exports.inferenceOperation.id, { onDelete: 'restrict' }),
    activityId: opaqueByteaColumn('activity_id').notNull(),
    ordinal: (0, pg_core_1.integer)('ordinal').notNull(),
    nativeAttempt: (0, pg_core_1.integer)('native_attempt').notNull().default(1),
    phase: (0, pg_core_1.text)('phase').notNull().$type(),
    wireHash: (0, pg_core_1.text)('wire_hash').notNull(),
    wireBytes: (0, pg_core_1.integer)('wire_bytes').notNull(),
    routeHash: (0, pg_core_1.text)('route_hash').notNull(),
    state: (0, pg_core_1.text)('state')
        .notNull()
        .$type(),
    revision: (0, pg_core_1.integer)('revision').notNull(),
    reservationRequests: (0, pg_core_1.bigint)('reservation_requests', {
        mode: 'bigint',
    }).notNull(),
    reservationInputTokens: (0, pg_core_1.bigint)('reservation_input_tokens', {
        mode: 'bigint',
    }).notNull(),
    reservationGeneratedTokens: (0, pg_core_1.bigint)('reservation_generated_tokens', {
        mode: 'bigint',
    }).notNull(),
    reservationBackgroundJobs: (0, pg_core_1.bigint)('reservation_background_jobs', {
        mode: 'bigint',
    }).notNull(),
    reservationMicrousd: (0, pg_core_1.bigint)('reservation_microusd', {
        mode: 'bigint',
    }).notNull(),
    actualRequests: (0, pg_core_1.bigint)('actual_requests', { mode: 'bigint' }),
    actualInputTokens: (0, pg_core_1.bigint)('actual_input_tokens', { mode: 'bigint' }),
    actualGeneratedTokens: (0, pg_core_1.bigint)('actual_generated_tokens', {
        mode: 'bigint',
    }),
    actualBackgroundJobs: (0, pg_core_1.bigint)('actual_background_jobs', { mode: 'bigint' }),
    actualMicrousd: (0, pg_core_1.bigint)('actual_microusd', { mode: 'bigint' }),
    dispatchAt: (0, pg_core_1.timestamp)('dispatch_at', { withTimezone: true, precision: 3 }),
    settledAt: (0, pg_core_1.timestamp)('settled_at', { withTimezone: true, precision: 3 }),
    createdAt: (0, pg_core_1.timestamp)('created_at', { withTimezone: true, precision: 3 })
        .notNull()
        .default((0, drizzle_orm_1.sql) `clock_timestamp()`),
    updatedAt: (0, pg_core_1.timestamp)('updated_at', { withTimezone: true, precision: 3 })
        .notNull()
        .default((0, drizzle_orm_1.sql) `clock_timestamp()`),
    dispatchReceipt: (0, pg_core_1.jsonb)('dispatch_receipt').$type(),
    dispatchHash: (0, pg_core_1.text)('dispatch_hash'),
    receipt: (0, pg_core_1.jsonb)('receipt').$type(),
    receiptHash: (0, pg_core_1.text)('receipt_hash'),
    result: (0, pg_core_1.jsonb)('result').$type(),
    resultHash: (0, pg_core_1.text)('result_hash'),
    partialEvidence: (0, pg_core_1.jsonb)('partial_evidence').$type(),
    conflictEvidence: (0, pg_core_1.jsonb)('conflict_evidence').$type(),
    outcome: (0, pg_core_1.text)('outcome').$type(),
    failureCode: (0, pg_core_1.text)('failure_code'),
}, (t) => [
    (0, pg_core_1.unique)('inference_attempt_id_operation').on(t.id, t.operationId),
    (0, pg_core_1.unique)('inference_attempt_operation_activity').on(t.operationId, t.activityId),
    (0, pg_core_1.unique)('inference_attempt_operation_ordinal').on(t.operationId, t.ordinal),
    (0, pg_core_1.uniqueIndex)('inference_attempt_outstanding')
        .on(t.operationId)
        .where((0, drizzle_orm_1.sql) `${t.state} IN ('reserved', 'dispatched', 'uncertain')`),
    (0, pg_core_1.check)('inference_attempt_state', (0, drizzle_orm_1.sql) `${t.state} IN ('reserved', 'dispatched', 'uncertain', 'settled', 'unsent')`),
    (0, pg_core_1.check)('inference_attempt_revision', revisionRange(t.revision)),
    (0, pg_core_1.check)('inference_attempt_ordinal', (0, drizzle_orm_1.sql) `${t.ordinal} BETWEEN 1 AND 2`),
    (0, pg_core_1.check)('inference_attempt_native_attempt', (0, drizzle_orm_1.sql) `${t.nativeAttempt} = 1`),
    (0, pg_core_1.check)('inference_attempt_phase', (0, drizzle_orm_1.sql) `${t.phase} IN ('tool', 'terminal')`),
    (0, pg_core_1.check)('inference_attempt_wire_hash', sha256Pattern(t.wireHash)),
    (0, pg_core_1.check)('inference_attempt_route_hash', sha256Pattern(t.routeHash)),
    (0, pg_core_1.check)('inference_attempt_wire_bytes', (0, drizzle_orm_1.sql) `${t.wireBytes} BETWEEN 1 AND 32768`),
    (0, pg_core_1.check)('inference_attempt_activity_id', opaqueBounded(t.activityId)),
    (0, pg_core_1.check)('inference_attempt_reservation_requests', nonnegativeBigint(t.reservationRequests)),
    (0, pg_core_1.check)('inference_attempt_reservation_input_tokens', nonnegativeBigint(t.reservationInputTokens)),
    (0, pg_core_1.check)('inference_attempt_reservation_generated_tokens', nonnegativeBigint(t.reservationGeneratedTokens)),
    (0, pg_core_1.check)('inference_attempt_reservation_background_jobs', nonnegativeBigint(t.reservationBackgroundJobs)),
    (0, pg_core_1.check)('inference_attempt_reservation_microusd', nonnegativeBigint(t.reservationMicrousd)),
    (0, pg_core_1.check)('inference_attempt_actual_nonnegative', (0, drizzle_orm_1.sql) `
        (${t.actualRequests} IS NULL OR ${t.actualRequests} >= 0)
        AND (${t.actualInputTokens} IS NULL OR ${t.actualInputTokens} >= 0)
        AND (${t.actualGeneratedTokens} IS NULL OR ${t.actualGeneratedTokens} >= 0)
        AND (${t.actualBackgroundJobs} IS NULL OR ${t.actualBackgroundJobs} >= 0)
        AND (${t.actualMicrousd} IS NULL OR ${t.actualMicrousd} >= 0)
      `),
    (0, pg_core_1.check)('inference_attempt_actual_all_or_none', (0, drizzle_orm_1.sql) `
        (
          ${t.actualRequests} IS NULL
          AND ${t.actualInputTokens} IS NULL
          AND ${t.actualGeneratedTokens} IS NULL
          AND ${t.actualBackgroundJobs} IS NULL
          AND ${t.actualMicrousd} IS NULL
        )
        OR (
          ${t.actualRequests} IS NOT NULL
          AND ${t.actualInputTokens} IS NOT NULL
          AND ${t.actualGeneratedTokens} IS NOT NULL
          AND ${t.actualBackgroundJobs} IS NOT NULL
          AND ${t.actualMicrousd} IS NOT NULL
        )
      `),
    (0, pg_core_1.check)('inference_attempt_outcome', (0, drizzle_orm_1.sql) `${t.outcome} IS NULL OR ${t.outcome} IN ('delivered', 'failed-known-usage', 'refused-unsent')`),
    (0, pg_core_1.check)('inference_attempt_failure_code', (0, drizzle_orm_1.sql) `${t.failureCode} IS NULL OR char_length(${t.failureCode}) BETWEEN 1 AND 100`),
    (0, pg_core_1.check)('inference_attempt_reserved', (0, drizzle_orm_1.sql) `
        (${t.state} <> 'reserved')
        OR (
          ${t.dispatchAt} IS NULL
          AND ${t.dispatchHash} IS NULL
          AND ${t.dispatchReceipt} IS NULL
          AND ${t.settledAt} IS NULL
          AND ${t.outcome} IS NULL
          AND ${t.actualRequests} IS NULL
          AND ${t.receipt} IS NULL
          AND ${t.receiptHash} IS NULL
          AND ${t.result} IS NULL
          AND ${t.resultHash} IS NULL
        )
      `),
    (0, pg_core_1.check)('inference_attempt_dispatched', (0, drizzle_orm_1.sql) `
        (${t.state} NOT IN ('dispatched', 'uncertain'))
        OR (
          ${t.dispatchAt} IS NOT NULL
          AND ${t.dispatchHash} IS NOT NULL
          AND ${t.dispatchReceipt} IS NOT NULL
          AND jsonb_typeof(${t.dispatchReceipt}) = 'object'
          AND ${t.dispatchHash} ~ '^[a-f0-9]{64}$'
          AND ${t.settledAt} IS NULL
          AND ${t.outcome} IS NULL
          AND ${t.actualRequests} IS NULL
          AND ${t.receipt} IS NULL
          AND ${t.receiptHash} IS NULL
          AND ${t.result} IS NULL
          AND ${t.resultHash} IS NULL
        )
      `),
    (0, pg_core_1.check)('inference_attempt_unsent', (0, drizzle_orm_1.sql) `
        (${t.state} <> 'unsent')
        OR (
          ${t.dispatchAt} IS NULL
          AND ${t.dispatchHash} IS NULL
          AND ${t.dispatchReceipt} IS NULL
          AND ${t.settledAt} IS NOT NULL
          AND ${t.outcome} = 'refused-unsent'
          AND ${t.actualRequests} = 0
          AND ${t.actualInputTokens} = 0
          AND ${t.actualGeneratedTokens} = 0
          AND ${t.actualBackgroundJobs} = 0
          AND ${t.actualMicrousd} = 0
          AND ${t.receipt} IS NOT NULL
          AND ${t.receiptHash} IS NOT NULL
          AND jsonb_typeof(${t.receipt}) = 'object'
          AND ${t.receiptHash} ~ '^[a-f0-9]{64}$'
          AND ${t.result} IS NULL
          AND ${t.resultHash} IS NULL
        )
      `),
    (0, pg_core_1.check)('inference_attempt_settled', (0, drizzle_orm_1.sql) `
        (${t.state} <> 'settled')
        OR (
          ${t.dispatchAt} IS NOT NULL
          AND ${t.dispatchHash} IS NOT NULL
          AND ${t.dispatchReceipt} IS NOT NULL
          AND ${t.settledAt} IS NOT NULL
          AND ${t.actualRequests} IS NOT NULL
          AND ${t.actualInputTokens} IS NOT NULL
          AND ${t.actualGeneratedTokens} IS NOT NULL
          AND ${t.actualBackgroundJobs} IS NOT NULL
          AND ${t.actualMicrousd} IS NOT NULL
          AND ${t.actualRequests} = 1
          AND ${t.receipt} IS NOT NULL
          AND ${t.receiptHash} IS NOT NULL
          AND jsonb_typeof(${t.receipt}) = 'object'
          AND ${t.receiptHash} ~ '^[a-f0-9]{64}$'
          AND ${t.outcome} IN ('delivered', 'failed-known-usage')
        )
      `),
    (0, pg_core_1.check)('inference_attempt_result_delivery', (0, drizzle_orm_1.sql) `
        (${t.outcome} = 'delivered') = (
          ${t.result} IS NOT NULL
          AND ${t.resultHash} IS NOT NULL
          AND jsonb_typeof(${t.result}) = 'object'
          AND ${t.resultHash} ~ '^[a-f0-9]{64}$'
        )
      `),
    (0, pg_core_1.check)('inference_attempt_failure_code_terminal', (0, drizzle_orm_1.sql) `
        (${t.outcome} = 'delivered' AND ${t.failureCode} IS NULL)
        OR (${t.outcome} = 'failed-known-usage' AND ${t.failureCode} IS NOT NULL)
        OR (${t.outcome} = 'refused-unsent' AND ${t.failureCode} IS NULL)
        OR (${t.outcome} IS NULL AND ${t.failureCode} IS NULL)
      `),
    (0, pg_core_1.check)('inference_attempt_partial_evidence', (0, drizzle_orm_1.sql) `${t.partialEvidence} IS NULL OR jsonb_typeof(${t.partialEvidence}) = 'object'`),
    (0, pg_core_1.check)('inference_attempt_conflict_evidence', (0, drizzle_orm_1.sql) `${t.conflictEvidence} IS NULL OR jsonb_typeof(${t.conflictEvidence}) = 'object'`),
]);
