/** `story_execution_invocation` table (SCHEMA section 1). Declaration only; no fixture/D04 FKs. */
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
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
} from './columns.js';
import { storyExecution } from './execution.js';

export const INVOCATION_STATES = ['reserved', 'settled', 'presented'] as const;

export const storyExecutionInvocation = pgTable(
  'story_execution_invocation',
  {
    invocationId: localUuid('invocation_id').primaryKey(),
    operationId: localUuid('operation_id').notNull(),
    missionId: localUuid('mission_id').notNull(),
    runId: nativeUuid('run_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    activityId: cText('activity_id').notNull(),
    capability: cText('capability').notNull(),
    requestBytes: bytes('request_bytes').notNull(),
    requestSha: cText('request_sha').notNull(),
    ownerReceiptId: localUuid('owner_receipt_id').notNull(),
    state: cText('state').notNull(),
    effectBytes: bytes('effect_bytes'),
    effectSha: cText('effect_sha'),
    presentationBytes: bytes('presentation_bytes'),
    presentationSha: cText('presentation_sha'),
  },
  (t) => [
    // Exact nonnull bound tuple; run_id is NOT NULL here, so MATCH SIMPLE cannot skip the check.
    foreignKey({
      name: 'story_execution_invocation_scope_fk',
      columns: [t.operationId, t.missionId, t.runId],
      foreignColumns: [
        storyExecution.operationId,
        storyExecution.missionId,
        storyExecution.runId,
      ],
    })
      .onDelete('no action')
      .onUpdate('no action'),
    unique('story_execution_invocation_ordinal_uq').on(
      t.operationId,
      t.ordinal,
    ),
    unique('story_execution_invocation_activity_uq').on(
      t.operationId,
      t.activityId,
    ),
    unique('story_execution_invocation_receipt_uq').on(t.ownerReceiptId),

    check(
      'story_execution_invocation_local_ids',
      sql`${localUuidV4(t.invocationId)} AND ${localUuidV4(t.operationId)} AND ${localUuidV4(t.missionId)} AND ${localUuidV4(t.ownerReceiptId)}`,
    ),
    check('story_execution_invocation_run_id', nativeNonNil(t.runId)),
    check(
      'story_execution_invocation_digests',
      sql`${shaShape(t.requestSha)} AND (${t.effectSha} IS NULL OR ${shaShape(t.effectSha)}) AND (${t.presentationSha} IS NULL OR ${shaShape(t.presentationSha)})`,
    ),
    check(
      'story_execution_invocation_bounds',
      sql`${textBound(t.activityId, 128)} AND ${textBound(t.capability, 64)} AND ${bytesBound(t.requestBytes, 2048)} AND (${t.effectBytes} IS NULL OR ${bytesBound(t.effectBytes, 512)}) AND (${t.presentationBytes} IS NULL OR ${bytesBound(t.presentationBytes, 1024)})`,
    ),
    check(
      'story_execution_invocation_ordinal_capability',
      sql`(${t.ordinal} = 1 AND ${t.capability} = 'fixture.read.v1') OR (${t.ordinal} = 2 AND ${t.capability} = 'fixture.stage.v1')`,
    ),
    check(
      'story_execution_invocation_state',
      oneOf(t.state, INVOCATION_STATES),
    ),
    check(
      'story_execution_invocation_effect_pair',
      sql`(${t.state} = 'reserved' AND ${t.effectBytes} IS NULL AND ${t.effectSha} IS NULL) OR (${t.state} IN ('settled','presented') AND ${t.effectBytes} IS NOT NULL AND ${t.effectSha} IS NOT NULL)`,
    ),
    check(
      'story_execution_invocation_presentation_pair',
      sql`(${t.state} = 'presented' AND ${t.presentationBytes} IS NOT NULL AND ${t.presentationSha} IS NOT NULL) OR (${t.state} IN ('reserved','settled') AND ${t.presentationBytes} IS NULL AND ${t.presentationSha} IS NULL)`,
    ),
  ],
);
