import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  smallint,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { story } from '@offscreen/stories/db';
import { bytea, hex64, inList, ts } from '../../legacy/db/tables/columns.js';

export const TEXT_ENCODINGS = ['raw', 'zstd', 'zstd-delta'] as const;
/** Delta-chain depth ceiling, matching Text Versioning's `CHAIN_POLICY`. */
export const MAX_TEXT_DEPTH = 32;

/**
 * Every text body Story Play stores: passages, workspace revisions, tool results, model
 * inputs and outputs. One row per text, identified by `id`; nothing else stores story text.
 * A tombstone (`erased_at` set) has no payload and no base and is never revived.
 */
export const storyText = pgTable(
  'story_text',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id').notNull(),
    digest: text('digest').notNull(),
    byteLength: integer('byte_length').notNull(),
    encoding: text('encoding').notNull(),
    baseId: uuid('base_id'),
    depth: smallint('depth').notNull(),
    chainBytes: integer('chain_bytes').notNull(),
    payload: bytea('payload'),
    erasedAt: ts('erased_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'story_text_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_text_base_id_fkey',
      columns: [t.baseId],
      foreignColumns: [t.id],
    }).onDelete('restrict'),
    index('story_text_story_id_idx').on(t.storyId),
    index('story_text_base_id_idx').on(t.baseId),
    check('story_text_digest_check', hex64('digest')),
    check('story_text_encoding_check', inList('encoding', TEXT_ENCODINGS)),
    check(
      'story_text_payload_erased_check',
      sql`(payload is null) = (erased_at is not null)`,
    ),
    check(
      'story_text_delta_base_check',
      sql`erased_at is not null or (encoding = 'zstd-delta') = (base_id is not null)`,
    ),
    check(
      'story_text_depth_check',
      sql`depth between 0 and ${sql.raw(String(MAX_TEXT_DEPTH))}`,
    ),
    check('story_text_chain_bytes_check', sql`chain_bytes >= 0`),
    check('story_text_byte_length_check', sql`byte_length >= 0`),
  ],
);
