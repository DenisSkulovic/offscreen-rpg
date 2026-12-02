/** `story_execution_delivery` table (SCHEMA section 1). Declaration only; no publication ledger. */
import { sql } from 'drizzle-orm';
import { check, foreignKey, pgTable, unique } from 'drizzle-orm/pg-core';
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
} from './columns.js';
import { storyExecution } from './execution.js';

export const DELIVERY_STATUSES = [
  'completed',
  'denied',
  'failed',
  'limit-reached',
  'uncertain',
] as const;

export const storyExecutionDelivery = pgTable(
  'story_execution_delivery',
  {
    deliveryId: localUuid('delivery_id').primaryKey(),
    operationId: localUuid('operation_id').notNull(),
    missionId: localUuid('mission_id').notNull(),
    runId: nativeUuid('run_id').notNull(),
    prepareSha: cText('prepare_sha').notNull(),
    status: cText('status').notNull(),
    terminalBytes: bytes('terminal_bytes').notNull(),
    terminalSha: cText('terminal_sha').notNull(),
    observationBytes: bytes('observation_bytes').notNull(),
    observationSha: cText('observation_sha').notNull(),
    deliveryBytes: bytes('delivery_bytes').notNull(),
    deliverySha: cText('delivery_sha').notNull(),
    bodyBytes: bytes('body_bytes'),
    bodySha: cText('body_sha'),
    sealBytes: bytes('seal_bytes'),
    sealSha: cText('seal_sha'),
    resultBytes: bytes('result_bytes'),
    resultSha: cText('result_sha'),
  },
  (t) => [
    foreignKey({
      name: 'story_execution_delivery_scope_fk',
      columns: [t.operationId, t.missionId, t.runId],
      foreignColumns: [
        storyExecution.operationId,
        storyExecution.missionId,
        storyExecution.runId,
      ],
    })
      .onDelete('no action')
      .onUpdate('no action'),
    unique('story_execution_delivery_operation_uq').on(t.operationId),

    check(
      'story_execution_delivery_local_ids',
      sql`${localUuidV4(t.deliveryId)} AND ${localUuidV4(t.operationId)} AND ${localUuidV4(t.missionId)}`,
    ),
    check('story_execution_delivery_run_id', nativeNonNil(t.runId)),
    check(
      'story_execution_delivery_digests',
      sql`${shaShape(t.prepareSha)} AND ${shaShape(t.terminalSha)} AND ${shaShape(t.observationSha)} AND ${shaShape(t.deliverySha)} AND (${t.bodySha} IS NULL OR ${shaShape(t.bodySha)}) AND (${t.sealSha} IS NULL OR ${shaShape(t.sealSha)}) AND (${t.resultSha} IS NULL OR ${shaShape(t.resultSha)})`,
    ),
    check(
      'story_execution_delivery_bounds',
      sql`${textBound(t.status, 16)} AND ${bytesBound(t.terminalBytes, 8192)} AND ${bytesBound(t.observationBytes, 4096)} AND ${bytesBound(t.deliveryBytes, 2048)} AND (${t.bodyBytes} IS NULL OR ${bytesBound(t.bodyBytes, 12288)}) AND (${t.sealBytes} IS NULL OR ${bytesBound(t.sealBytes, 2048)}) AND (${t.resultBytes} IS NULL OR ${bytesBound(t.resultBytes, 2048)})`,
    ),
    check(
      'story_execution_delivery_status',
      oneOf(t.status, DELIVERY_STATUSES),
    ),
    check(
      'story_execution_delivery_body_pair',
      sql`(${t.bodyBytes} IS NULL AND ${t.bodySha} IS NULL) OR (${t.bodyBytes} IS NOT NULL AND ${t.bodySha} IS NOT NULL)`,
    ),
    check(
      'story_execution_delivery_seal_pair',
      sql`(${t.sealBytes} IS NULL AND ${t.sealSha} IS NULL) OR (${t.sealBytes} IS NOT NULL AND ${t.sealSha} IS NOT NULL)`,
    ),
    check(
      'story_execution_delivery_result_pair',
      sql`(${t.resultBytes} IS NULL AND ${t.resultSha} IS NULL) OR (${t.resultBytes} IS NOT NULL AND ${t.resultSha} IS NOT NULL)`,
    ),
    check(
      'story_execution_delivery_chain',
      sql`(${t.sealBytes} IS NULL OR ${t.bodyBytes} IS NOT NULL) AND (${t.resultBytes} IS NULL OR ${t.sealBytes} IS NOT NULL)`,
    ),
    check(
      'story_execution_delivery_completed_only',
      sql`${t.status} = 'completed' OR (${t.bodyBytes} IS NULL AND ${t.sealBytes} IS NULL AND ${t.resultBytes} IS NULL)`,
    ),
  ],
);
