import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { hex64, inList, ts } from './columns.js';
import { storyPlayContent } from './content.js';
import { storyPlayAttempt } from './gameplay.js';

export const TOOL_EFFECT_STATUSES = [
  'reserved',
  'not_invoked',
  'invoked',
  'ok',
  'recoverable',
  'denied',
  'failed',
  'unknown',
  'cancelled',
] as const;
export const STEP_STATUSES = [
  'reserved',
  'dispatched',
  'answer',
  'proposals',
  'refused',
  'failed',
  'unknown',
  'cancelled',
] as const;
/** A step refused before T1 reserves has no Usage attempt. */
export const UNRESERVED_STEP_REASONS = [
  'content-erased',
  'wire-unstable',
] as const;

export const storyPlayToolEffect = pgTable(
  'story_play_tool_effect',
  {
    attemptId: uuid('attempt_id').notNull(),
    effectKey: text('effect_key').notNull(),
    ordinal: integer('ordinal').notNull(),
    toolName: text('tool_name').notNull(),
    toolVersion: text('tool_version').notNull(),
    inputDigest: text('input_digest').notNull(),
    effectiveInputDigest: text('effective_input_digest').notNull(),
    status: text('status').notNull(),
    receiptRef: text('receipt_ref'),
    // {scope, document_id, revision, range} entries; validated by the owning operation.
    servedObservations: jsonb('served_observations'),
    resultDigest: text('result_digest'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'story_play_tool_effect_pkey',
      columns: [t.attemptId, t.effectKey],
    }),
    foreignKey({
      name: 'story_play_tool_effect_attempt_id_fkey',
      columns: [t.attemptId],
      foreignColumns: [storyPlayAttempt.id],
    }).onDelete('restrict'),
    unique('story_play_tool_effect_attempt_id_ordinal_key').on(
      t.attemptId,
      t.ordinal,
    ),
    check(
      'story_play_tool_effect_status_check',
      inList('status', TOOL_EFFECT_STATUSES),
    ),
    check('story_play_tool_effect_ordinal_check', sql`ordinal >= 1`),
    check('story_play_tool_effect_input_digest_check', hex64('input_digest')),
    check(
      'story_play_tool_effect_effective_input_digest_check',
      hex64('effective_input_digest'),
    ),
    check(
      'story_play_tool_effect_result_digest_check',
      sql`result_digest is null or result_digest ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);

/** One provider step of an attempt (shared contracts §4.1). */
export const storyPlayStep = pgTable(
  'story_play_step',
  {
    attemptId: uuid('attempt_id').notNull(),
    stepId: text('step_id').notNull(),
    logicalAttemptId: text('logical_attempt_id').notNull(),
    storyId: uuid('story_id').notNull(),
    ordinal: bigint('ordinal', { mode: 'bigint' }).notNull(),
    turnId: text('turn_id').notNull(),
    parentEffectKey: text('parent_effect_key'),
    status: text('status').notNull(),
    reason: text('reason'),
    usageAttemptId: uuid('usage_attempt_id'),
    physicalDispatchKey: text('physical_dispatch_key'),
    // Normalized content digests, route and options; not byte-exact wire.
    inputManifest: jsonb('input_manifest').notNull(),
    resultDigest: text('result_digest'),
    usageSummary: jsonb('usage_summary'),
    createdAt: ts('created_at').notNull().defaultNow(),
    dispatchedAt: ts('dispatched_at'),
    terminalAt: ts('terminal_at'),
  },
  (t) => [
    primaryKey({
      name: 'story_play_step_pkey',
      columns: [t.attemptId, t.stepId, t.logicalAttemptId],
    }),
    foreignKey({
      name: 'story_play_step_attempt_id_fkey',
      columns: [t.attemptId],
      foreignColumns: [storyPlayAttempt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_play_step_result_content_fkey',
      columns: [t.storyId, t.resultDigest],
      foreignColumns: [storyPlayContent.storyId, storyPlayContent.digest],
    }).onDelete('restrict'),
    unique('story_play_step_attempt_id_ordinal_key').on(t.attemptId, t.ordinal),
    unique('story_play_step_usage_attempt_id_key').on(t.usageAttemptId),
    unique('story_play_step_physical_dispatch_key_key').on(
      t.physicalDispatchKey,
    ),
    check('story_play_step_status_check', inList('status', STEP_STATUSES)),
    check('story_play_step_ordinal_check', sql`ordinal >= 1`),
    check(
      'story_play_step_unreserved_check',
      sql`usage_attempt_id is not null or (status = 'failed' and reason is not null and ${inList('reason', UNRESERVED_STEP_REASONS)})`,
    ),
    check(
      'story_play_step_dispatch_key_check',
      sql`(physical_dispatch_key is null) = (usage_attempt_id is null)`,
    ),
    check(
      'story_play_step_result_check',
      sql`(result_digest is not null) = (status in ('answer', 'proposals'))`,
    ),
  ],
);
