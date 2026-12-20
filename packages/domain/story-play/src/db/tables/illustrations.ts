import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { usageOperation } from '@offscreen/usage/db';
import { hex64, inList, ts } from './columns.js';
import { STEP_MODES, storyPassage } from './progression.js';

export const ILLUSTRATION_STATES = ['pending', 'shown', 'failed'] as const;
export const ILLUSTRATION_SUBMISSIONS = [
  'unsent',
  'sending',
  'accepted',
  'not_sent',
  'unknown',
] as const;

/**
 * One illustration of a published passage and the job that makes it (SP-219). The prompt
 * is not stored: it is derived from the passage text when the job is prepared.
 */
export const storyIllustration = pgTable(
  'story_illustration',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id').notNull(),
    passageNumber: integer('passage_number').notNull(),
    actorId: text('actor_id').notNull(),
    operationId: uuid('operation_id').notNull(),
    state: text('state').notNull().default('pending'),
    failure: text('failure'),
    submission: text('submission').notNull().default('unsent'),
    requestId: text('request_id'),
    objectKey: text('object_key'),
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
      name: 'story_illustration_story_id_passage_number_fkey',
      columns: [t.storyId, t.passageNumber],
      foreignColumns: [storyPassage.storyId, storyPassage.number],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_illustration_operation_id_fkey',
      columns: [t.operationId],
      foreignColumns: [usageOperation.id],
    }).onDelete('restrict'),
    uniqueIndex('story_illustration_operation_id_idx').on(t.operationId),
    uniqueIndex('story_illustration_live_passage_idx')
      .on(t.storyId, t.passageNumber)
      .where(sql`state <> 'failed'`),
    check(
      'story_illustration_state_check',
      inList('state', ILLUSTRATION_STATES),
    ),
    check(
      'story_illustration_submission_check',
      inList('submission', ILLUSTRATION_SUBMISSIONS),
    ),
    check(
      'story_illustration_image_sha256_check',
      sql`image_sha256 is null or ${hex64('image_sha256')}`,
    ),
    check(
      'story_illustration_shown_check',
      sql`state <> 'shown' or (object_key is not null and content_type is not null and width is not null and height is not null and byte_size is not null and image_sha256 is not null)`,
    ),
  ],
);

/**
 * An erased illustration's stored image (named by the id, SP-216) and provider job, waiting to be
 * deleted (SP-222). It names no story, passage, participant or text. `attempted_at` is recorded
 * just before each attempt, so the queue's order is the longest waiting first (SP-218). The
 * record ends when both are confirmed gone.
 */
export const storyIllustrationDisposal = pgTable(
  'story_illustration_disposal',
  {
    id: uuid('id').primaryKey(),
    requestId: text('request_id').notNull(),
    mode: text('mode').$type<(typeof STEP_MODES)[number]>().notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    attemptedAt: ts('attempted_at'),
  },
  (t) => [
    index('story_illustration_disposal_order_idx').on(
      sql`coalesce(${t.attemptedAt}, ${t.createdAt})`,
      t.id,
    ),
    check('story_illustration_disposal_mode_check', inList('mode', STEP_MODES)),
  ],
);
