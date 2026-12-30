import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { usageOperation } from '@offscreen/usage/db';
import { IMAGE_JOB_FAILURES } from '../image-job-failure.types.js';
import { ts } from './timestamp.table.js';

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
 * One funded image job (IMJ-78). It holds no account and no text: the subject is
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
    /** The size the consumer named (IMJ-97); both empty when it named none (IMJ-86). */
    requestedWidth: integer('requested_width'),
    requestedHeight: integer('requested_height'),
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
    // Both or neither, and within PIX-58: a single empty one makes the first term false.
    check(
      'model_image_job_requested_size_check',
      sql`(requested_width is null) = (requested_height is null) and requested_width between 256 and 1024 and requested_width % 16 = 0 and requested_height between 256 and 1024 and requested_height % 16 = 0`,
    ),
    check(
      'model_image_job_delivered_check',
      sql`state <> 'delivered' or (content_type is not null and width is not null and height is not null and byte_size is not null and image_sha256 is not null)`,
    ),
  ],
);
