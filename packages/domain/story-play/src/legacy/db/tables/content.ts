import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { story } from '@offscreen/stories/db';
import { bytea, hex64, inList, ts } from './columns.js';

export const CONTENT_ENCODINGS = ['raw', 'zstd', 'zstd-delta'] as const;
export const CONTENT_CLASSES = ['authoritative', 'optional'] as const;
/** Delta-chain depth ceiling (STOR-INV-1 §7.1 chain policy). */
export const MAX_CONTENT_DEPTH = 32;

/**
 * The story's single body store: working revisions, retained drafts, tool
 * inputs and results, model inputs and outputs. Insert-only except the columns
 * granted in T06. A tombstone (`erased_at` set) keeps its digest and has no
 * `root_depth_check`: its `base_digest` is NULL and its depth is unchanged.
 */
export const storyPlayContent = pgTable(
  'story_play_content',
  {
    storyId: uuid('story_id').notNull(),
    digest: text('digest').notNull(),
    mediaType: text('media_type').notNull(),
    byteLength: integer('byte_length').notNull(),
    encoding: text('encoding').notNull(),
    baseDigest: text('base_digest'),
    depth: smallint('depth').notNull(),
    chainBytes: integer('chain_bytes').notNull(),
    // STORAGE EXTERNAL is set by the T06 migration; NULL once erased.
    payload: bytea('payload'),
    erasedAt: ts('erased_at'),
    class: text('class').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'story_play_content_pkey',
      columns: [t.storyId, t.digest],
    }),
    foreignKey({
      name: 'story_play_content_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'story_play_content_base_fkey',
      columns: [t.storyId, t.baseDigest],
      foreignColumns: [t.storyId, t.digest],
    }).onDelete('no action'),
    index('story_play_content_base_idx').on(t.storyId, t.baseDigest),
    check('story_play_content_digest_check', hex64('digest')),
    check(
      'story_play_content_base_digest_check',
      sql`base_digest is null or base_digest ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'story_play_content_encoding_check',
      inList('encoding', CONTENT_ENCODINGS),
    ),
    check('story_play_content_class_check', inList('class', CONTENT_CLASSES)),
    check(
      'story_play_content_payload_erased_check',
      sql`(payload is null) = (erased_at is not null)`,
    ),
    check(
      'story_play_content_delta_base_check',
      sql`erased_at is not null or (encoding = 'zstd-delta') = (base_digest is not null)`,
    ),
    check(
      'story_play_content_depth_check',
      sql`depth between 0 and ${sql.raw(String(MAX_CONTENT_DEPTH))}`,
    ),
    check('story_play_content_chain_bytes_check', sql`chain_bytes >= 0`),
    check('story_play_content_byte_length_check', sql`byte_length >= 0`),
    check(
      'story_play_content_media_type_check',
      sql`char_length(media_type) between 1 and 255`,
    ),
  ],
);
