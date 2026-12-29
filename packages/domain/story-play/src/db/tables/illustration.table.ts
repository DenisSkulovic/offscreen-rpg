import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { modelImageJob } from '@offscreen/image-jobs/db';
import { story } from '@offscreen/stories/db';
import { inList, ts } from './column.table.js';

export const ILLUSTRATION_STATES = ['pending', 'shown', 'failed'] as const;

/**
 * One illustration of a published passage and its image job (SP-219). The job owns the funded
 * operation, the submission and the stored image; the prompt is never stored.
 */
export const storyIllustration = pgTable(
  'story_illustration',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id').notNull(),
    passageNumber: integer('passage_number').notNull(),
    actorId: text('actor_id').notNull(),
    jobId: uuid('job_id').notNull(),
    state: text('state').notNull().default('pending'),
    failure: text('failure'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'story_illustration_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_illustration_job_id_fkey',
      columns: [t.jobId],
      foreignColumns: [modelImageJob.id],
    }).onDelete('restrict'),
    // Every picture of a passage, the failed ones too, and every picture of a story (SP-165).
    index('story_illustration_story_id_passage_number_created_at_idx').on(
      t.storyId,
      t.passageNumber,
      t.createdAt,
    ),
    uniqueIndex('story_illustration_job_id_idx').on(t.jobId),
    uniqueIndex('story_illustration_live_passage_idx')
      .on(t.storyId, t.passageNumber)
      .where(sql`state <> 'failed'`),
    check(
      'story_illustration_state_check',
      inList('state', ILLUSTRATION_STATES),
    ),
    check('story_illustration_passage_number_check', sql`passage_number >= 1`),
  ],
);
