/** `story_execution` custody table (SCHEMA section 1). Declaration only. */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  unique,
} from 'drizzle-orm/pg-core';
import {
  bytes,
  bytesBound,
  cText,
  localUuid,
  localUuidV4,
  nativeNonNil,
  nativeUuid,
  oneOf,
  shaShape,
  textBound,
  ts,
} from './columns.js';

export const EXECUTION_PHASES = [
  'dispatching',
  'parked',
  'executing',
  'sealing',
  'result-ready',
  'held',
  'uncertain',
  'published',
  'rejected',
] as const;

export const EXECUTION_REASONS = [
  'start-exhausted',
  'unreserved-native',
  'native-mismatch',
  'native-terminal',
  'authority-revoked',
  'observation-unavailable',
  'deadline',
  'effect-unsettled',
  'invalid-result',
  'custody-conflict',
] as const;

export const storyExecution = pgTable(
  'story_execution',
  {
    operationId: localUuid('operation_id').primaryKey(),
    missionId: localUuid('mission_id').notNull(),
    ownerId: cText('owner_id').notNull(),
    campaignId: localUuid('campaign_id').notNull(),
    sceneId: localUuid('scene_id').notNull(),
    capture: bytes('capture').notNull(),
    captureSha: cText('capture_sha').notNull(),
    namespaceId: nativeUuid('namespace_id').notNull(),
    namespaceName: cText('namespace_name').notNull(),
    workflowId: cText('workflow_id').notNull(),
    workflowType: cText('workflow_type').notNull(),
    queue: cText('queue').notNull(),
    bundleSha: cText('bundle_sha').notNull(),
    startBytes: bytes('start_bytes').notNull(),
    startSha: cText('start_sha').notNull(),
    createdAt: ts('created_at').notNull(),
    startUntil: ts('start_until').notNull(),
    bindUntil: ts('bind_until').notNull(),
    startCount: integer('start_count').notNull().default(0),
    reservationId: localUuid('reservation_id'),
    reservedAt: ts('reserved_at'),
    nextStartAt: ts('next_start_at'),
    positiveSeen: boolean('positive_seen').notNull().default(false),
    candidateRunId: nativeUuid('candidate_run_id'),
    runId: nativeUuid('run_id'),
    boundAt: ts('bound_at'),
    terminalSeenAt: ts('terminal_seen_at'),
    executeUntil: ts('execute_until'),
    phase: cText('phase').notNull(),
    reason: cText('reason'),
    version: integer('version').notNull().default(1),
    dueAt: ts('due_at'),
    observeCount: integer('observe_count').notNull().default(0),
    observeUntil: ts('observe_until'),
    pubCount: integer('pub_count').notNull().default(0),
    pubReservationId: localUuid('pub_reservation_id'),
    pubReservedAt: ts('pub_reserved_at'),
    pubNextAt: ts('pub_next_at'),
    pubUntil: ts('pub_until'),
    prepareBytes: bytes('prepare_bytes'),
    prepareSha: cText('prepare_sha'),
  },
  (t) => [
    unique('story_execution_mission_uq').on(t.missionId),
    unique('story_execution_scene_uq').on(t.sceneId),
    unique('story_execution_route_uq').on(t.namespaceId, t.workflowId),
    unique('story_execution_scope_uq').on(t.operationId, t.missionId, t.runId),
    index('story_execution_due')
      .on(t.dueAt, t.operationId)
      .where(sql`${t.dueAt} IS NOT NULL`),

    // Identity, digest and bounded text/bytes domains.
    check(
      'story_execution_local_ids',
      sql`${localUuidV4(t.operationId)} AND ${localUuidV4(t.missionId)} AND ${localUuidV4(t.campaignId)} AND ${localUuidV4(t.sceneId)} AND (${t.reservationId} IS NULL OR ${localUuidV4(t.reservationId)}) AND (${t.pubReservationId} IS NULL OR ${localUuidV4(t.pubReservationId)})`,
    ),
    check(
      'story_execution_native_ids',
      sql`${nativeNonNil(t.namespaceId)} AND (${t.candidateRunId} IS NULL OR ${nativeNonNil(t.candidateRunId)}) AND (${t.runId} IS NULL OR ${nativeNonNil(t.runId)})`,
    ),
    check(
      'story_execution_digests',
      sql`${shaShape(t.captureSha)} AND ${shaShape(t.bundleSha)} AND ${shaShape(t.startSha)} AND (${t.prepareSha} IS NULL OR ${shaShape(t.prepareSha)})`,
    ),
    check(
      'story_execution_text_bounds',
      sql`${textBound(t.ownerId, 128)} AND ${textBound(t.namespaceName, 128)} AND ${textBound(t.workflowId, 128)} AND ${textBound(t.workflowType, 64)} AND ${textBound(t.queue, 128)} AND ${textBound(t.phase, 24)} AND (${t.reason} IS NULL OR ${textBound(t.reason, 32)})`,
    ),
    check(
      'story_execution_byte_bounds',
      sql`${bytesBound(t.capture, 8192)} AND ${bytesBound(t.startBytes, 512)} AND (${t.prepareBytes} IS NULL OR ${bytesBound(t.prepareBytes, 512)})`,
    ),
    check(
      'story_execution_prepare_pair',
      sql`(${t.prepareBytes} IS NULL AND ${t.prepareSha} IS NULL) OR (${t.prepareBytes} IS NOT NULL AND ${t.prepareSha} IS NOT NULL AND ${t.runId} IS NOT NULL)`,
    ),
    check('story_execution_phase', oneOf(t.phase, EXECUTION_PHASES)),
    check(
      'story_execution_reason',
      sql`${t.reason} IS NULL OR ${oneOf(t.reason, EXECUTION_REASONS)}`,
    ),
    check(
      'story_execution_reason_phase',
      sql`(${t.phase} IN ('parked','held','uncertain','rejected') AND ${t.reason} IS NOT NULL) OR (${t.phase} IN ('dispatching','executing','sealing','result-ready','published') AND ${t.reason} IS NULL)`,
    ),
    check(
      'story_execution_phase_binding',
      sql`(${t.phase} IN ('dispatching','parked') AND ${t.runId} IS NULL) OR (${t.phase} IN ('executing','sealing','result-ready','published') AND ${t.runId} IS NOT NULL) OR ${t.phase} IN ('held','uncertain','rejected')`,
    ),

    // Start reservations.
    check('story_execution_start_count', sql`${t.startCount} BETWEEN 0 AND 3`),
    check(
      'story_execution_start_pair',
      sql`(${t.startCount} = 0 AND ${t.reservationId} IS NULL AND ${t.reservedAt} IS NULL) OR (${t.startCount} > 0 AND ${t.reservationId} IS NOT NULL AND ${t.reservedAt} IS NOT NULL)`,
    ),
    check(
      'story_execution_next_start',
      sql`((${t.startCount} = 0 OR ${t.startCount} = 3) AND ${t.nextStartAt} IS NULL) OR ((${t.startCount} = 1 OR ${t.startCount} = 2) AND ${t.nextStartAt} IS NOT NULL AND ${t.reservedAt} IS NOT NULL AND ${t.nextStartAt} >= ${t.reservedAt})`,
    ),
    check(
      'story_execution_horizons',
      sql`${t.startUntil} = ${t.createdAt} + interval '90 seconds' AND ${t.bindUntil} = ${t.createdAt} + interval '120 seconds'`,
    ),
    check(
      'story_execution_reserved_before_start_until',
      sql`${t.reservedAt} IS NULL OR ${t.reservedAt} < ${t.startUntil}`,
    ),

    // Sticky positive and binding.
    check(
      'story_execution_candidate_positive',
      sql`${t.candidateRunId} IS NULL OR ${t.positiveSeen}`,
    ),
    check(
      'story_execution_bind_quad',
      sql`(${t.runId} IS NULL AND ${t.boundAt} IS NULL AND ${t.executeUntil} IS NULL AND ${t.observeUntil} IS NULL) OR (${t.runId} IS NOT NULL AND ${t.boundAt} IS NOT NULL AND ${t.executeUntil} IS NOT NULL AND ${t.observeUntil} IS NOT NULL)`,
    ),
    check(
      'story_execution_bound_requires',
      sql`${t.runId} IS NULL OR (${t.startCount} BETWEEN 1 AND 3 AND ${t.reservationId} IS NOT NULL AND ${t.reservedAt} IS NOT NULL AND ${t.positiveSeen} AND ${t.candidateRunId} IS NOT NULL AND ${t.candidateRunId} = ${t.runId} AND ${t.boundAt} IS NOT NULL AND ${t.boundAt} < ${t.bindUntil} AND ${t.executeUntil} = ${t.boundAt} + interval '600 seconds' AND ${t.observeUntil} = ${t.boundAt} + interval '600 seconds')`,
    ),
    check(
      'story_execution_zero_positive_parked',
      sql`NOT (${t.positiveSeen} AND ${t.startCount} = 0) OR (${t.phase} = 'parked' AND ${t.runId} IS NULL AND ${t.reason} IS NOT NULL AND ${t.reason} = 'unreserved-native')`,
    ),
    check(
      'story_execution_terminal_bound',
      sql`${t.terminalSeenAt} IS NULL OR ${t.runId} IS NOT NULL`,
    ),

    // Counters and publication-only window.
    check(
      'story_execution_version',
      sql`${t.version} BETWEEN 1 AND 2147483647`,
    ),
    check(
      'story_execution_observe_count',
      sql`${t.observeCount} BETWEEN 0 AND 121`,
    ),
    check('story_execution_pub_count', sql`${t.pubCount} BETWEEN 0 AND 3`),
    check(
      'story_execution_pub_pair',
      sql`(${t.pubCount} = 0 AND ${t.pubReservationId} IS NULL AND ${t.pubReservedAt} IS NULL) OR (${t.pubCount} > 0 AND ${t.pubReservationId} IS NOT NULL AND ${t.pubReservedAt} IS NOT NULL)`,
    ),
    check(
      'story_execution_pub_next',
      sql`((${t.pubCount} = 0 OR ${t.pubCount} = 3) AND ${t.pubNextAt} IS NULL) OR ((${t.pubCount} = 1 OR ${t.pubCount} = 2) AND ${t.pubNextAt} IS NOT NULL)`,
    ),
  ],
);
