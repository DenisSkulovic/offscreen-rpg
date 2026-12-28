import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { storedText } from '@offscreen/text-versioning/db';
import { collectionEdition } from './edition.table.js';
import { inList, tsvector } from './columns.table.js';

/**
 * DC-170: the largest UTF-8 size of a body that may stand stored. More was once admitted than a
 * write admits now (DC-84), so readers of stored bodies are bound by this.
 */
export const MAX_STORED_BODY_BYTES = 8_388_608;

export const INDEXED_EDITION_MODES = ['eager', 'on-demand'] as const;

/** Derived: decoded text of the bodies that are searchable now (open or in an indexed edition). */
export const collectionSearchText = pgTable(
  'collection_search_text',
  {
    collectionId: uuid('collection_id').notNull(),
    textId: uuid('text_id').notNull(),
    text: text('text').notNull(),
    utf8Bytes: integer('utf8_bytes').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'collection_search_text_pkey',
      columns: [t.collectionId, t.textId],
    }),
    foreignKey({
      name: 'collection_search_text_collection_id_text_id_fkey',
      columns: [t.collectionId, t.textId],
      foreignColumns: [storedText.scopeId, storedText.id],
    }).onDelete('restrict'),
    check(
      'collection_search_text_utf8_bytes_check',
      sql`utf8_bytes between 0 and ${sql.raw(String(MAX_STORED_BODY_BYTES))} and utf8_bytes = octet_length(text)`,
    ),
    // Substring/grep support (RET E2); requires the pg_trgm extension.
    index('collection_search_text_trgm_idx').using(
      'gin',
      t.text.op('gin_trgm_ops'),
    ),
  ],
);

/** Derived: dropping a search text drops its chunks with it (the one CASCADE in this schema). */
export const collectionSearchChunk = pgTable(
  'collection_search_chunk',
  {
    collectionId: uuid('collection_id').notNull(),
    textId: uuid('text_id').notNull(),
    chunkOrdinal: integer('chunk_ordinal').notNull(),
    // Unicode code-point offsets, half-open, PostgreSQL substr semantics.
    startCp: integer('start_cp').notNull(),
    endCp: integer('end_cp').notNull(),
    tsv: tsvector('tsv').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'collection_search_chunk_pkey',
      columns: [t.collectionId, t.textId, t.chunkOrdinal],
    }),
    foreignKey({
      name: 'collection_search_chunk_collection_id_text_id_fkey',
      columns: [t.collectionId, t.textId],
      foreignColumns: [
        collectionSearchText.collectionId,
        collectionSearchText.textId,
      ],
    }).onDelete('cascade'),
    check(
      'collection_search_chunk_bounds_check',
      sql`chunk_ordinal >= 0 and start_cp >= 0 and end_cp > start_cp`,
    ),
    index('collection_search_chunk_tsv_idx').using('gin', t.tsv),
  ],
);

/** Editions pinned by adoption; `mode` records whether their text was indexed eagerly. */
export const collectionIndexedEdition = pgTable(
  'collection_indexed_edition',
  {
    collectionId: uuid('collection_id').notNull(),
    edition: integer('edition').notNull(),
    mode: text('mode').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'collection_indexed_edition_pkey',
      columns: [t.collectionId, t.edition],
    }),
    foreignKey({
      name: 'collection_indexed_edition_edition_fkey',
      columns: [t.collectionId, t.edition],
      foreignColumns: [
        collectionEdition.collectionId,
        collectionEdition.edition,
      ],
    }).onDelete('restrict'),
    check(
      'collection_indexed_edition_mode_check',
      inList('mode', INDEXED_EDITION_MODES),
    ),
  ],
);
