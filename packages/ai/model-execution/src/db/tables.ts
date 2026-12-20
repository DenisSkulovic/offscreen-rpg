import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { usageAttempt, usageOperation } from '@offscreen/usage/db';
import { storedText, textScope } from '@offscreen/text-versioning/db';
import { IMAGE_JOB_FAILURES } from '../image-job/failures.js';

const CALL_STATES = [
  'recorded',
  'reserved',
  'authorized',
  'held',
  'accepted',
  'settled',
  'released',
] as const;

const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });

const states = sql.raw(CALL_STATES.map((state) => `'${state}'`).join(','));

/** One funded model call, identified by its Usage operation and ordinal (MEX-23). Only this package writes it. */
export const modelCall = pgTable(
  'model_call',
  {
    id: uuid('id').primaryKey(),
    operationId: uuid('operation_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    scopeId: uuid('scope_id').notNull(),
    deadline: ts('deadline').notNull(),
    inputTextId: uuid('input_text_id').notNull(),
    reservationKey: text('reservation_key').notNull(),
    usageAttemptId: uuid('usage_attempt_id'),
    state: text('state', { enum: CALL_STATES }).notNull(),
    resultTextId: uuid('result_text_id'),
    resultDigest: text('result_digest'),
    evidence: jsonb('evidence'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'model_call_operation_id_fkey',
      columns: [t.operationId],
      foreignColumns: [usageOperation.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'model_call_scope_id_fkey',
      columns: [t.scopeId],
      foreignColumns: [textScope.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'model_call_usage_attempt_id_fkey',
      columns: [t.usageAttemptId],
      foreignColumns: [usageAttempt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'model_call_scope_id_input_text_id_fkey',
      columns: [t.scopeId, t.inputTextId],
      foreignColumns: [storedText.scopeId, storedText.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'model_call_scope_id_result_text_id_fkey',
      columns: [t.scopeId, t.resultTextId],
      foreignColumns: [storedText.scopeId, storedText.id],
    }).onDelete('restrict'),
    unique('model_call_operation_id_ordinal_key').on(t.operationId, t.ordinal),
    unique('model_call_operation_id_reservation_key_key').on(
      t.operationId,
      t.reservationKey,
    ),
    check('model_call_ordinal_check', sql`ordinal >= 1`),
    check('model_call_state_check', sql`state in (${states})`),
    check(
      'model_call_result_digest_check',
      sql`result_digest is null or result_digest ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);

const IMAGE_JOB_STATES = ['pending', 'delivered', 'failed'] as const;
const IMAGE_SUBMISSIONS = [
  'unsent',
  'sending',
  'accepted',
  'not_sent',
  'unknown',
] as const;

const listOf = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(','));

/**
 * One funded image job (MEX-51). It holds no story, passage, participant or text: the subject is
 * the consumer's opaque id. The prompt is never stored. Only this package writes it.
 */
export const modelImageJob = pgTable(
  'model_image_job',
  {
    id: uuid('id').primaryKey(),
    operationId: uuid('operation_id').notNull(),
    consumer: text('consumer').notNull(),
    subject: text('subject').notNull(),
    route: text('route').notNull(),
    state: text('state', { enum: IMAGE_JOB_STATES })
      .notNull()
      .default('pending'),
    submission: text('submission', { enum: IMAGE_SUBMISSIONS })
      .notNull()
      .default('unsent'),
    failure: text('failure', { enum: IMAGE_JOB_FAILURES }),
    requestId: text('request_id'),
    deadline: ts('deadline').notNull(),
    contentType: text('content_type'),
    width: integer('width'),
    height: integer('height'),
    byteSize: bigint('byte_size', { mode: 'number' }),
    imageSha256: text('image_sha256'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'model_image_job_operation_id_fkey',
      columns: [t.operationId],
      foreignColumns: [usageOperation.id],
    }).onDelete('restrict'),
    unique('model_image_job_operation_id_key').on(t.operationId),
    index('model_image_job_pending_idx')
      .on(t.createdAt)
      .where(sql`state = 'pending'`),
    check(
      'model_image_job_state_check',
      sql`state in (${listOf(IMAGE_JOB_STATES)})`,
    ),
    check(
      'model_image_job_submission_check',
      sql`submission in (${listOf(IMAGE_SUBMISSIONS)})`,
    ),
    check(
      'model_image_job_failure_check',
      sql`failure is null or failure in (${listOf(IMAGE_JOB_FAILURES)})`,
    ),
    check(
      'model_image_job_image_sha256_check',
      sql`image_sha256 is null or image_sha256 ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'model_image_job_delivered_check',
      sql`state <> 'delivered' or (content_type is not null and width is not null and height is not null and byte_size is not null and image_sha256 is not null)`,
    ),
  ],
);

/**
 * A job's stored image (named by the job id) and provider job, waiting to be deleted (MEX-52). It
 * names no subject, story, participant or text. `attempted_at` is recorded just before each attempt,
 * so the queue's order is the longest waiting first (MEX-48).
 */
export const modelImageJobDisposal = pgTable(
  'model_image_job_disposal',
  {
    id: uuid('id').primaryKey(),
    requestId: text('request_id').notNull(),
    route: text('route').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    attemptedAt: ts('attempted_at'),
  },
  (t) => [
    foreignKey({
      name: 'model_image_job_disposal_id_fkey',
      columns: [t.id],
      foreignColumns: [modelImageJob.id],
    }).onDelete('restrict'),
    index('model_image_job_disposal_order_idx').on(
      sql`coalesce(${t.attemptedAt}, ${t.createdAt})`,
      t.id,
    ),
  ],
);
