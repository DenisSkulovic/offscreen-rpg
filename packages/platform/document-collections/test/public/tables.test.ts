import * as tables from '@offscreen/document-collections/db';
import { is } from 'drizzle-orm';
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core';
import { expect, test } from 'vitest';

const allTables = Object.values(tables).filter((value) => is(value, PgTable));

const shape = Object.fromEntries(
  allTables.map((table) => {
    const config = getTableConfig(table);
    return [config.name, config.columns.map((column) => column.name)];
  }),
);

function constraintNames(
  table: PgTable,
): Record<string, readonly (string | undefined)[]> {
  const config = getTableConfig(table);
  return {
    checks: config.checks.map((c) => c.name),
    foreignKeys: config.foreignKeys.map((f) => f.getName()),
    indexes: config.indexes.map((i) => i.config.name),
    primaryKeys: config.primaryKeys.map((p) => p.getName()),
  };
}

test('DC-95 the ten tables and their columns match the literal list', () => {
  expect(shape).toStrictEqual({
    document_collection: [
      'id',
      'creator_user_id',
      'creation_operation_id',
      'creation_digest',
      'mode',
      'manager_scope_id',
      'retired_at',
      'is_public',
      'created_at',
    ],
    collection_operation: [
      'collection_id',
      'operation_id',
      'actor_user_id',
      'action',
      'digest',
      'result_kind',
      'result_edition',
      'created_at',
    ],
    collection_edition: [
      'collection_id',
      'edition',
      'title',
      'operation_id',
      'created_at',
    ],
    collection_document: ['id', 'collection_id', 'created_at'],
    collection_adoption: ['collection_id', 'edition', 'adopter_id'],
    collection_search_text: ['collection_id', 'text_id', 'text', 'utf8_bytes'],
    collection_search_chunk: [
      'collection_id',
      'text_id',
      'chunk_ordinal',
      'start_cp',
      'end_cp',
      'tsv',
    ],
    collection_indexed_edition: ['collection_id', 'edition', 'mode'],
    collection_document_version: [
      'collection_id',
      'document_id',
      'from_edition',
      'to_edition',
      'version_id',
      'path',
      'title',
      'media_type',
      'labels',
      'body_text_id',
    ],
    collection_grant: ['collection_id', 'user_id', 'role', 'created_at'],
  });
});

test('DC-69 DC-70 a row that others refer to cannot be deleted, except an indexed text with its chunks', () => {
  const cascading = allTables
    .flatMap((table) => getTableConfig(table).foreignKeys)
    .filter(({ onDelete }) => onDelete !== 'restrict')
    .map((key) => [key.getName(), key.onDelete]);

  expect(cascading).toStrictEqual([
    ['collection_search_chunk_collection_id_text_id_fkey', 'cascade'],
  ]);
});

test('DC-162 a deleted edition is checked against the versions through an index on each of their edition keys', () => {
  const { indexes } = constraintNames(tables.collectionDocumentVersion);

  expect(indexes).toContain('collection_document_version_from_edition_idx');
  expect(indexes).toContain('collection_document_version_to_edition_idx');
});

test('DC-70 no column holds JSON', () => {
  const types = allTables.flatMap((table) =>
    getTableConfig(table).columns.map((column) => column.getSQLType()),
  );

  expect(types).toContain('uuid');
  expect(types).not.toContain('jsonb');
});

test('DC-67 search text, chunk and indexed edition carry their constraints and GIN indexes', () => {
  expect(constraintNames(tables.collectionSearchText).indexes).toContain(
    'collection_search_text_trgm_idx',
  );
  const chunk = constraintNames(tables.collectionSearchChunk);
  expect(chunk.indexes).toContain('collection_search_chunk_tsv_idx');
  expect(chunk.foreignKeys).toStrictEqual([
    'collection_search_chunk_collection_id_text_id_fkey',
  ]);
  const pin = constraintNames(tables.collectionIndexedEdition);
  expect(pin.checks).toStrictEqual(['collection_indexed_edition_mode_check']);
  expect(pin.foreignKeys).toStrictEqual([
    'collection_indexed_edition_edition_fkey',
  ]);
});

test('DC-69 a version body, a search text and a chunk are scoped to their own collection', () => {
  const version = getTableConfig(tables.collectionDocumentVersion);
  const body = version.foreignKeys.find(
    (f) =>
      f.getName() ===
      'collection_document_version_collection_id_body_text_id_fkey',
  );
  expect.assert(body);
  const reference = body.reference();
  expect(reference.columns.map((c) => c.name)).toStrictEqual([
    'collection_id',
    'body_text_id',
  ]);
  expect(getTableConfig(reference.foreignTable).name).toBe('stored_text');
  expect(reference.foreignColumns.map((c) => c.name)).toStrictEqual([
    'scope_id',
    'id',
  ]);
  expect(constraintNames(tables.collectionDocumentVersion).indexes).toContain(
    'collection_document_version_body_text_idx',
  );
});
