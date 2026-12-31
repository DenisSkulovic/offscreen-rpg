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
import { storyIllustrationOffer } from './illustration-offer.table.js';

const ILLUSTRATION_STATES = ['pending', 'shown', 'failed'] as const;

/**
 * One illustration of a published passage and its image job (IL-15). The job owns the funded
 * operation, the submission and the stored image; the prompt is never stored.
 */
export const storyIllustration = pgTable(
  'story_illustration',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id').notNull(),
    passageNumber: integer('passage_number').notNull(),
    /** The offer that was asked for; none for what a server of C2 wrote by passage (IL-42, IL-45). */
    offerNumber: integer('offer_number'),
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
    foreignKey({
      name: 'story_illustration_offer_fkey',
      columns: [t.storyId, t.passageNumber, t.offerNumber],
      foreignColumns: [
        storyIllustrationOffer.storyId,
        storyIllustrationOffer.passageNumber,
        storyIllustrationOffer.number,
      ],
    }).onDelete('restrict'),
    // Every picture of a passage, the failed ones too, and every picture of a story (IL-17).
    index('story_illustration_story_id_passage_number_created_at_idx').on(
      t.storyId,
      t.passageNumber,
      t.createdAt,
    ),
    // The newest picture of each offer of a passage, and the shown ones (IL-46).
    index('story_illustration_story_passage_offer_created_at_idx').on(
      t.storyId,
      t.passageNumber,
      t.offerNumber,
      t.createdAt,
    ),
    uniqueIndex('story_illustration_job_id_idx').on(t.jobId),
    // One live picture for each offer, and one for a passage among those without (IL-15, IL-45).
    uniqueIndex('story_illustration_live_passage_idx')
      .on(t.storyId, t.passageNumber)
      .where(sql`state <> 'failed' and offer_number is null`),
    uniqueIndex('story_illustration_live_offer_idx')
      .on(t.storyId, t.passageNumber, t.offerNumber)
      .where(sql`state <> 'failed' and offer_number is not null`),
    check(
      'story_illustration_state_check',
      inList('state', ILLUSTRATION_STATES),
    ),
    check('story_illustration_passage_number_check', sql`passage_number >= 1`),
  ],
);
