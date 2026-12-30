import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  integer,
  pgTable,
  primaryKey,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { story } from '@offscreen/stories/db';
import { inList } from './column.table.js';

export const OFFER_SHAPES = ['landscape', 'portrait', 'square'] as const;

/**
 * What a passage offers to have drawn (IL-26, IL-44). Written once: the application's login cannot
 * change a row. Place, shape and words may be absent, for the offer of a picture from before offers.
 */
export const storyIllustrationOffer = pgTable(
  'story_illustration_offer',
  {
    storyId: uuid('story_id').notNull(),
    passageNumber: integer('passage_number').notNull(),
    number: integer('number').notNull(),
    place: integer('place'),
    shape: text('shape', { enum: OFFER_SHAPES }),
    title: text('title'),
    description: text('description'),
    prompt: text('prompt'),
  },
  (t) => [
    primaryKey({
      name: 'story_illustration_offer_pkey',
      columns: [t.storyId, t.passageNumber, t.number],
    }),
    foreignKey({
      name: 'story_illustration_offer_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    check(
      'story_illustration_offer_passage_number_check',
      sql`passage_number >= 1`,
    ),
    check(
      'story_illustration_offer_number_check',
      sql`number >= 1 and number <= 8`,
    ),
    check(
      'story_illustration_offer_shape_check',
      inList('shape', OFFER_SHAPES),
    ),
  ],
);
