import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  integer,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { collectionOperation, documentCollection } from './collection.table.js';
import { ts } from './columns.table.js';

export const collectionEdition = pgTable(
  'collection_edition',
  {
    collectionId: uuid('collection_id').notNull(),
    edition: integer('edition').notNull(),
    title: text('title').notNull(),
    // The edition points at its receipt, never the reverse. Null for genesis, and after an erasure.
    operationId: uuid('operation_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'collection_edition_pkey',
      columns: [t.collectionId, t.edition],
    }),
    foreignKey({
      name: 'collection_edition_collection_id_fkey',
      columns: [t.collectionId],
      foreignColumns: [documentCollection.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'collection_edition_operation_fkey',
      columns: [t.collectionId, t.operationId],
      foreignColumns: [
        collectionOperation.collectionId,
        collectionOperation.operationId,
      ],
    }).onDelete('restrict'),
    unique('collection_edition_operation_key').on(
      t.collectionId,
      t.operationId,
    ),
    check('collection_edition_edition_check', sql`edition >= 0`),
    check(
      'collection_edition_genesis_operation_check',
      sql`edition > 0 or operation_id is null`,
    ),
    check(
      'collection_edition_title_check',
      sql`char_length(title) between 1 and 200`,
    ),
  ],
);

export const collectionDocument = pgTable(
  'collection_document',
  {
    id: uuid('id').primaryKey(),
    collectionId: uuid('collection_id').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'collection_document_collection_id_fkey',
      columns: [t.collectionId],
      foreignColumns: [documentCollection.id],
    }).onDelete('restrict'),
    unique('collection_document_collection_id_id_key').on(t.collectionId, t.id),
  ],
);
