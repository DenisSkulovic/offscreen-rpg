import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  uuid,
} from 'drizzle-orm/pg-core';
import { storyConfiguration } from '@offscreen/stories/db';
import { ts } from './column.table.js';
import { MAX_DOCUMENTS_AT_HAND, storyStep } from './progression.table.js';

/** What a setup step published; the highest number of a story is its current setup. */
export const storySetup = pgTable(
  'story_setup',
  {
    storyId: uuid('story_id').notNull(),
    number: integer('number').notNull(),
    libraryEdition: integer('library_edition').notNull(),
    atHand: jsonb('at_hand').notNull(),
    keptForRevision: integer('kept_for_revision'),
    publishedAt: ts('published_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'story_setup_pkey', columns: [t.storyId, t.number] }),
    foreignKey({
      name: 'story_setup_step_fkey',
      columns: [t.storyId, t.number],
      foreignColumns: [storyStep.storyId, storyStep.setupNumber],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_setup_kept_for_revision_fkey', // No index: revisions are never deleted or re-keyed.
      columns: [t.storyId, t.keptForRevision],
      foreignColumns: [storyConfiguration.storyId, storyConfiguration.revision],
    }).onDelete('restrict'),
    check(
      'story_setup_at_hand_check',
      sql`jsonb_typeof(at_hand) = 'array' and jsonb_array_length(at_hand) <= ${sql.raw(String(MAX_DOCUMENTS_AT_HAND))}`,
    ),
  ],
);
