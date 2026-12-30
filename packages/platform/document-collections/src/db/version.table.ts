import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  AnyPgColumn,
  CheckBuilder,
  ForeignKeyBuilder,
} from 'drizzle-orm/pg-core';
import { storedText } from '@offscreen/text-versioning/db';
import { collectionDocument, collectionEdition } from './edition.table.js';
import { cText } from './columns.table.js';

export const collectionDocumentVersion = pgTable(
  'collection_document_version',
  {
    collectionId: uuid('collection_id').notNull(),
    documentId: uuid('document_id').notNull(),
    fromEdition: integer('from_edition').notNull(),
    // Exclusive end; null while the interval is open.
    toEdition: integer('to_edition'),
    versionId: uuid('version_id').notNull(),
    path: cText('path').notNull(),
    title: text('title').notNull(),
    mediaType: text('media_type').notNull(),
    labels: text('labels')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    bodyTextId: uuid('body_text_id').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'collection_document_version_pkey',
      columns: [t.collectionId, t.documentId, t.fromEdition],
    }),
    ...versionForeignKeys(t),
    unique('collection_document_version_version_id_key').on(t.versionId),
    // At most one open interval per path and per document.
    uniqueIndex('collection_document_version_open_path_key')
      .on(t.collectionId, t.path)
      .where(sql`to_edition is null`),
    uniqueIndex('collection_document_version_open_document_key')
      .on(t.collectionId, t.documentId)
      .where(sql`to_edition is null`),
    index('collection_document_version_path_idx').on(
      t.collectionId,
      t.path,
      t.fromEdition,
    ),
    // For the edition keys: an erasure deletes editions, and each one is looked up here.
    index('collection_document_version_from_edition_idx').on(
      t.collectionId,
      t.fromEdition,
    ),
    index('collection_document_version_to_edition_idx').on(
      t.collectionId,
      t.toEdition,
    ),
    index('collection_document_version_body_text_idx').on(
      t.collectionId,
      t.bodyTextId,
    ),
    ...versionChecks(),
  ],
);

function versionForeignKeys(
  t: Record<
    'collectionId' | 'documentId' | 'fromEdition' | 'toEdition' | 'bodyTextId',
    AnyPgColumn
  >,
): ForeignKeyBuilder[] {
  return [
    foreignKey({
      name: 'collection_document_version_document_fkey',
      columns: [t.collectionId, t.documentId],
      foreignColumns: [collectionDocument.collectionId, collectionDocument.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'collection_document_version_from_edition_fkey',
      columns: [t.collectionId, t.fromEdition],
      foreignColumns: [
        collectionEdition.collectionId,
        collectionEdition.edition,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'collection_document_version_to_edition_fkey',
      columns: [t.collectionId, t.toEdition],
      foreignColumns: [
        collectionEdition.collectionId,
        collectionEdition.edition,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'collection_document_version_collection_id_body_text_id_fkey',
      columns: [t.collectionId, t.bodyTextId],
      foreignColumns: [storedText.scopeId, storedText.id],
    }).onDelete('restrict'),
  ];
}

function versionChecks(): CheckBuilder[] {
  return [
    check(
      'collection_document_version_interval_check',
      sql`from_edition >= 1 and (to_edition is null or to_edition > from_edition)`,
    ),
    check(
      'collection_document_version_path_check',
      sql`octet_length(path) between 1 and 1024`,
    ),
    check(
      'collection_document_version_title_check',
      sql`char_length(title) between 1 and 200`,
    ),
    check(
      'collection_document_version_media_type_check',
      sql`char_length(media_type) between 1 and 255`,
    ),
  ];
}
