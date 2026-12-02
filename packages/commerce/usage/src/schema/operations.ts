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
  unique,
  uniqueIndex,
  customType,
  type PgColumn,
} from 'drizzle-orm/pg-core';
import {
  storytellerCurrentOwnerGrant,
  storytellerCurrentPlatformPolicy,
  storytellerFunding,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import { story } from '@offscreen/story-persistence/stories';
import { inferenceGrantBinding, inferencePaidLane } from './authority.js';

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

export const inferenceOperation = pgTable(
  'inference_operation',
  {
    id: uuid('id')
      .primaryKey()
      .references(() => inferenceGrantBinding.operationId, {
        onDelete: 'restrict',
      }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => storytellerFunding.id, { onDelete: 'restrict' }),
    runId: uuid('run_id').notNull(),
    ownerId: text('owner_id').notNull(),
    grantId: uuid('grant_id')
      .notNull()
      .references(() => storytellerCurrentOwnerGrant.id, {
        onDelete: 'restrict',
      }),
    grantRevision: integer('grant_revision').notNull(),
    storyId: uuid('story_id').references(() => story.id, {
      onDelete: 'restrict',
    }),
    purpose: text('purpose').notNull(),
    recipeId: text('recipe_id')
      .notNull()
      .$type<'direct.v1' | 'read-then-result.v1'>(),
    namespaceId: uuid('namespace_id').notNull(),
    namespaceName: opaqueByteaColumn('namespace_name').notNull(),
    workflowId: opaqueByteaColumn('workflow_id').notNull(),
    runNativeId: opaqueByteaColumn('run_native_id').notNull(),
    workflowType: opaqueByteaColumn('workflow_type').notNull(),
    taskQueue: opaqueByteaColumn('task_queue').notNull(),
    routeId: text('route_id').notNull(),
    routeRevision: integer('route_revision').notNull(),
    priceVersion: text('price_version').notNull(),
    routeHash: text('route_hash').notNull(),
    admissionHash: text('admission_hash').notNull(),
    planHash: text('plan_hash').notNull(),
    plan: jsonb('plan').notNull().$type<unknown>(),
    authorityVector: jsonb('authority_vector').notNull().$type<unknown>(),
    platformId: uuid('platform_id')
      .notNull()
      .references(() => storytellerCurrentPlatformPolicy.id, {
        onDelete: 'restrict',
      }),
    platformRevision: integer('platform_revision').notNull(),
    deadline: timestamp('deadline', { withTimezone: true, precision: 3 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 })
      .notNull()
      .default(sql`clock_timestamp()`),
    updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 })
      .notNull()
      .default(sql`clock_timestamp()`),
    state: text('state')
      .notNull()
      .$type<'open' | 'held' | 'uncertain' | 'closed'>(),
    revision: integer('revision').notNull(),
    laneId: text('lane_id')
      .notNull()
      .default('primary')
      .references(() => inferencePaidLane.id, { onDelete: 'restrict' }),
    admittedAttempts: integer('admitted_attempts').notNull().default(0),
    dispatchedRounds: integer('dispatched_rounds').notNull().default(0),
    envelopeRequests: bigint('envelope_requests', { mode: 'bigint' }).notNull(),
    unallocatedRequests: bigint('unallocated_requests', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    pendingRequests: bigint('pending_requests', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    actualRequests: bigint('actual_requests', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    envelopeInputTokens: bigint('envelope_input_tokens', {
      mode: 'bigint',
    }).notNull(),
    unallocatedInputTokens: bigint('unallocated_input_tokens', {
      mode: 'bigint',
    })
      .notNull()
      .default(sql`0`),
    pendingInputTokens: bigint('pending_input_tokens', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    actualInputTokens: bigint('actual_input_tokens', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    envelopeGeneratedTokens: bigint('envelope_generated_tokens', {
      mode: 'bigint',
    }).notNull(),
    unallocatedGeneratedTokens: bigint('unallocated_generated_tokens', {
      mode: 'bigint',
    })
      .notNull()
      .default(sql`0`),
    pendingGeneratedTokens: bigint('pending_generated_tokens', {
      mode: 'bigint',
    })
      .notNull()
      .default(sql`0`),
    actualGeneratedTokens: bigint('actual_generated_tokens', {
      mode: 'bigint',
    })
      .notNull()
      .default(sql`0`),
    envelopeBackgroundJobs: bigint('envelope_background_jobs', {
      mode: 'bigint',
    }).notNull(),
    unallocatedBackgroundJobs: bigint('unallocated_background_jobs', {
      mode: 'bigint',
    })
      .notNull()
      .default(sql`0`),
    pendingBackgroundJobs: bigint('pending_background_jobs', {
      mode: 'bigint',
    })
      .notNull()
      .default(sql`0`),
    actualBackgroundJobs: bigint('actual_background_jobs', {
      mode: 'bigint',
    })
      .notNull()
      .default(sql`0`),
    envelopeMicrousd: bigint('envelope_microusd', { mode: 'bigint' }).notNull(),
    unallocatedMicrousd: bigint('unallocated_microusd', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    pendingMicrousd: bigint('pending_microusd', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    actualMicrousd: bigint('actual_microusd', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    closeReceipt: jsonb('close_receipt').$type<unknown>(),
    closeHash: text('close_hash'),
    closedAt: timestamp('closed_at', { withTimezone: true, precision: 3 }),
  },
  (t) => [
    foreignKey({
      name: 'inference_operation_run_account_fk',
      columns: [t.runId, t.accountId],
      foreignColumns: [storytellerRun.id, storytellerRun.accountId],
    }).onDelete('restrict'),
    unique('inference_operation_native_tuple').on(
      t.namespaceId,
      t.workflowId,
      t.runNativeId,
    ),
    uniqueIndex('inference_operation_lane_active')
      .on(t.laneId)
      .where(sql`${t.state} IN ('open', 'held', 'uncertain')`),
    index('inference_operation_account_run_state').on(
      t.accountId,
      t.runId,
      t.state,
    ),
    check(
      'inference_operation_state',
      sql`${t.state} IN ('open', 'held', 'uncertain', 'closed')`,
    ),
    check('inference_operation_grant_revision', revisionRange(t.grantRevision)),
    check('inference_operation_route_revision', revisionRange(t.routeRevision)),
    check(
      'inference_operation_platform_revision',
      revisionRange(t.platformRevision),
    ),
    check('inference_operation_revision', revisionRange(t.revision)),
    check(
      'inference_operation_purpose',
      sql`${t.purpose} ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'`,
    ),
    check(
      'inference_operation_route_id',
      sql`${t.routeId} ~ '^[a-z0-9][a-z0-9._:-]{0,99}$'`,
    ),
    check(
      'inference_operation_recipe_id',
      sql`${t.recipeId} IN ('direct.v1', 'read-then-result.v1')`,
    ),
    check('inference_operation_route_hash', sha256Pattern(t.routeHash)),
    check('inference_operation_admission_hash', sha256Pattern(t.admissionHash)),
    check('inference_operation_plan_hash', sha256Pattern(t.planHash)),
    check(
      'inference_operation_plan',
      sql`jsonb_typeof(${t.plan}) = 'object'`,
    ),
    check(
      'inference_operation_authority_vector',
      sql`
        jsonb_typeof(${t.authorityVector}) = 'object'
        AND ${t.authorityVector} ? 'schemaVersion'
        AND ${t.authorityVector}->>'schemaVersion' = '1'
        AND ${t.authorityVector} ? 'scopes'
        AND jsonb_typeof(${t.authorityVector}->'scopes') = 'array'
        AND ${t.authorityVector} ? 'sourceDigest'
      `,
    ),
    check('inference_operation_namespace_name', opaqueBounded(t.namespaceName)),
    check('inference_operation_workflow_id', opaqueBounded(t.workflowId)),
    check('inference_operation_run_native_id', opaqueBounded(t.runNativeId)),
    check('inference_operation_workflow_type', opaqueBounded(t.workflowType)),
    check('inference_operation_task_queue', opaqueBounded(t.taskQueue)),
    check(
      'inference_operation_admitted_attempts',
      sql`${t.admittedAttempts} BETWEEN 0 AND 2`,
    ),
    check(
      'inference_operation_dispatched_rounds',
      sql`${t.dispatchedRounds} BETWEEN 0 AND 2 AND ${t.dispatchedRounds} <= ${t.admittedAttempts}`,
    ),
    check('inference_operation_envelope_requests', nonnegativeBigint(t.envelopeRequests)),
    check(
      'inference_operation_unallocated_requests',
      nonnegativeBigint(t.unallocatedRequests),
    ),
    check('inference_operation_pending_requests', nonnegativeBigint(t.pendingRequests)),
    check('inference_operation_actual_requests', nonnegativeBigint(t.actualRequests)),
    check(
      'inference_operation_envelope_input_tokens',
      nonnegativeBigint(t.envelopeInputTokens),
    ),
    check(
      'inference_operation_unallocated_input_tokens',
      nonnegativeBigint(t.unallocatedInputTokens),
    ),
    check(
      'inference_operation_pending_input_tokens',
      nonnegativeBigint(t.pendingInputTokens),
    ),
    check(
      'inference_operation_actual_input_tokens',
      nonnegativeBigint(t.actualInputTokens),
    ),
    check(
      'inference_operation_envelope_generated_tokens',
      nonnegativeBigint(t.envelopeGeneratedTokens),
    ),
    check(
      'inference_operation_unallocated_generated_tokens',
      nonnegativeBigint(t.unallocatedGeneratedTokens),
    ),
    check(
      'inference_operation_pending_generated_tokens',
      nonnegativeBigint(t.pendingGeneratedTokens),
    ),
    check(
      'inference_operation_actual_generated_tokens',
      nonnegativeBigint(t.actualGeneratedTokens),
    ),
    check(
      'inference_operation_envelope_background_jobs',
      nonnegativeBigint(t.envelopeBackgroundJobs),
    ),
    check(
      'inference_operation_unallocated_background_jobs',
      nonnegativeBigint(t.unallocatedBackgroundJobs),
    ),
    check(
      'inference_operation_pending_background_jobs',
      nonnegativeBigint(t.pendingBackgroundJobs),
    ),
    check(
      'inference_operation_actual_background_jobs',
      nonnegativeBigint(t.actualBackgroundJobs),
    ),
    check(
      'inference_operation_envelope_microusd',
      nonnegativeBigint(t.envelopeMicrousd),
    ),
    check(
      'inference_operation_unallocated_microusd',
      nonnegativeBigint(t.unallocatedMicrousd),
    ),
    check(
      'inference_operation_pending_microusd',
      nonnegativeBigint(t.pendingMicrousd),
    ),
    check(
      'inference_operation_actual_microusd',
      nonnegativeBigint(t.actualMicrousd),
    ),
    check(
      'inference_operation_open_envelope',
      sql`
        (${t.state} <> 'open')
        OR (
          ${t.envelopeRequests}::numeric = ${t.actualRequests}::numeric + ${t.unallocatedRequests}::numeric + ${t.pendingRequests}::numeric
          AND ${t.envelopeInputTokens}::numeric = ${t.actualInputTokens}::numeric + ${t.unallocatedInputTokens}::numeric + ${t.pendingInputTokens}::numeric
          AND ${t.envelopeGeneratedTokens}::numeric = ${t.actualGeneratedTokens}::numeric + ${t.unallocatedGeneratedTokens}::numeric + ${t.pendingGeneratedTokens}::numeric
          AND ${t.envelopeBackgroundJobs}::numeric = ${t.actualBackgroundJobs}::numeric + ${t.unallocatedBackgroundJobs}::numeric + ${t.pendingBackgroundJobs}::numeric
          AND ${t.envelopeMicrousd}::numeric = ${t.actualMicrousd}::numeric + ${t.unallocatedMicrousd}::numeric + ${t.pendingMicrousd}::numeric
        )
      `,
    ),
    check(
      'inference_operation_open_requests',
      sql`
        (${t.state} <> 'open')
        OR (
          ${t.actualRequests} = ${t.dispatchedRounds}
          AND ${t.pendingRequests} IN (0, 1)
        )
      `,
    ),
    check(
      'inference_operation_closed',
      sql`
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
      `,
    ),
  ],
);

export const inferenceAttempt = pgTable(
  'inference_attempt',
  {
    id: uuid('id').primaryKey(),
    operationId: uuid('operation_id')
      .notNull()
      .references(() => inferenceOperation.id, { onDelete: 'restrict' }),
    activityId: opaqueByteaColumn('activity_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    nativeAttempt: integer('native_attempt').notNull().default(1),
    phase: text('phase').notNull().$type<'tool' | 'terminal'>(),
    wireHash: text('wire_hash').notNull(),
    wireBytes: integer('wire_bytes').notNull(),
    routeHash: text('route_hash').notNull(),
    state: text('state')
      .notNull()
      .$type<
        'reserved' | 'dispatched' | 'uncertain' | 'settled' | 'unsent'
      >(),
    revision: integer('revision').notNull(),
    reservationRequests: bigint('reservation_requests', {
      mode: 'bigint',
    }).notNull(),
    reservationInputTokens: bigint('reservation_input_tokens', {
      mode: 'bigint',
    }).notNull(),
    reservationGeneratedTokens: bigint('reservation_generated_tokens', {
      mode: 'bigint',
    }).notNull(),
    reservationBackgroundJobs: bigint('reservation_background_jobs', {
      mode: 'bigint',
    }).notNull(),
    reservationMicrousd: bigint('reservation_microusd', {
      mode: 'bigint',
    }).notNull(),
    actualRequests: bigint('actual_requests', { mode: 'bigint' }),
    actualInputTokens: bigint('actual_input_tokens', { mode: 'bigint' }),
    actualGeneratedTokens: bigint('actual_generated_tokens', {
      mode: 'bigint',
    }),
    actualBackgroundJobs: bigint('actual_background_jobs', { mode: 'bigint' }),
    actualMicrousd: bigint('actual_microusd', { mode: 'bigint' }),
    dispatchAt: timestamp('dispatch_at', { withTimezone: true, precision: 3 }),
    settledAt: timestamp('settled_at', { withTimezone: true, precision: 3 }),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 })
      .notNull()
      .default(sql`clock_timestamp()`),
    updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 })
      .notNull()
      .default(sql`clock_timestamp()`),
    dispatchReceipt: jsonb('dispatch_receipt').$type<unknown>(),
    dispatchHash: text('dispatch_hash'),
    receipt: jsonb('receipt').$type<unknown>(),
    receiptHash: text('receipt_hash'),
    result: jsonb('result').$type<unknown>(),
    resultHash: text('result_hash'),
    partialEvidence: jsonb('partial_evidence').$type<unknown>(),
    conflictEvidence: jsonb('conflict_evidence').$type<unknown>(),
    outcome: text('outcome').$type<
      'delivered' | 'failed-known-usage' | 'refused-unsent' | null
    >(),
    failureCode: text('failure_code'),
  },
  (t) => [
    unique('inference_attempt_id_operation').on(t.id, t.operationId),
    unique('inference_attempt_operation_activity').on(
      t.operationId,
      t.activityId,
    ),
    unique('inference_attempt_operation_ordinal').on(t.operationId, t.ordinal),
    uniqueIndex('inference_attempt_outstanding')
      .on(t.operationId)
      .where(sql`${t.state} IN ('reserved', 'dispatched', 'uncertain')`),
    check(
      'inference_attempt_state',
      sql`${t.state} IN ('reserved', 'dispatched', 'uncertain', 'settled', 'unsent')`,
    ),
    check('inference_attempt_revision', revisionRange(t.revision)),
    check('inference_attempt_ordinal', sql`${t.ordinal} BETWEEN 1 AND 2`),
    check('inference_attempt_native_attempt', sql`${t.nativeAttempt} = 1`),
    check(
      'inference_attempt_phase',
      sql`${t.phase} IN ('tool', 'terminal')`,
    ),
    check('inference_attempt_wire_hash', sha256Pattern(t.wireHash)),
    check('inference_attempt_route_hash', sha256Pattern(t.routeHash)),
    check(
      'inference_attempt_wire_bytes',
      sql`${t.wireBytes} BETWEEN 1 AND 32768`,
    ),
    check('inference_attempt_activity_id', opaqueBounded(t.activityId)),
    check(
      'inference_attempt_reservation_requests',
      nonnegativeBigint(t.reservationRequests),
    ),
    check(
      'inference_attempt_reservation_input_tokens',
      nonnegativeBigint(t.reservationInputTokens),
    ),
    check(
      'inference_attempt_reservation_generated_tokens',
      nonnegativeBigint(t.reservationGeneratedTokens),
    ),
    check(
      'inference_attempt_reservation_background_jobs',
      nonnegativeBigint(t.reservationBackgroundJobs),
    ),
    check(
      'inference_attempt_reservation_microusd',
      nonnegativeBigint(t.reservationMicrousd),
    ),
    check(
      'inference_attempt_actual_nonnegative',
      sql`
        (${t.actualRequests} IS NULL OR ${t.actualRequests} >= 0)
        AND (${t.actualInputTokens} IS NULL OR ${t.actualInputTokens} >= 0)
        AND (${t.actualGeneratedTokens} IS NULL OR ${t.actualGeneratedTokens} >= 0)
        AND (${t.actualBackgroundJobs} IS NULL OR ${t.actualBackgroundJobs} >= 0)
        AND (${t.actualMicrousd} IS NULL OR ${t.actualMicrousd} >= 0)
      `,
    ),
    check(
      'inference_attempt_actual_all_or_none',
      sql`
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
      `,
    ),
    check(
      'inference_attempt_outcome',
      sql`${t.outcome} IS NULL OR ${t.outcome} IN ('delivered', 'failed-known-usage', 'refused-unsent')`,
    ),
    check(
      'inference_attempt_failure_code',
      sql`${t.failureCode} IS NULL OR char_length(${t.failureCode}) BETWEEN 1 AND 100`,
    ),
    check(
      'inference_attempt_reserved',
      sql`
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
      `,
    ),
    check(
      'inference_attempt_dispatched',
      sql`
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
      `,
    ),
    check(
      'inference_attempt_unsent',
      sql`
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
      `,
    ),
    check(
      'inference_attempt_settled',
      sql`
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
      `,
    ),
    check(
      'inference_attempt_result_delivery',
      sql`
        (${t.outcome} = 'delivered') = (
          ${t.result} IS NOT NULL
          AND ${t.resultHash} IS NOT NULL
          AND jsonb_typeof(${t.result}) = 'object'
          AND ${t.resultHash} ~ '^[a-f0-9]{64}$'
        )
      `,
    ),
    check(
      'inference_attempt_failure_code_terminal',
      sql`
        (${t.outcome} = 'delivered' AND ${t.failureCode} IS NULL)
        OR (${t.outcome} = 'failed-known-usage' AND ${t.failureCode} IS NOT NULL)
        OR (${t.outcome} = 'refused-unsent' AND ${t.failureCode} IS NULL)
        OR (${t.outcome} IS NULL AND ${t.failureCode} IS NULL)
      `,
    ),
    check(
      'inference_attempt_partial_evidence',
      sql`${t.partialEvidence} IS NULL OR jsonb_typeof(${t.partialEvidence}) = 'object'`,
    ),
    check(
      'inference_attempt_conflict_evidence',
      sql`${t.conflictEvidence} IS NULL OR jsonb_typeof(${t.conflictEvidence}) = 'object'`,
    ),
  ],
);
