import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { is } = require('drizzle-orm');
const { PgTable, getTableConfig } = require('drizzle-orm/pg-core');
const tables = require('@offscreen/document-collections/db');

const shape = Object.fromEntries(
  Object.values(tables)
    .filter((value) => is(value, PgTable))
    .map((table) => {
      const config = getTableConfig(table);
      return [config.name, config.columns.map((column) => column.name)];
    }),
);

test('DC-95 the nine tables and their columns match the literal list', () => {
  assert.deepEqual(shape, {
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

const constraintNames = (table) => {
  const config = getTableConfig(table);
  return {
    checks: config.checks.map((c) => c.name),
    foreignKeys: config.foreignKeys.map((f) => f.getName()),
    indexes: config.indexes.map((i) => i.config.name),
    primaryKeys: config.primaryKeys.map((p) => p.getName()),
  };
};

test('DC-69 DC-70 every foreign key is RESTRICT, except the chunk cascade, and no typed field is jsonb', () => {
  const allowed = {
    collection_search_chunk_collection_id_text_id_fkey: 'cascade',
  };
  for (const table of Object.values(tables)) {
    if (!is(table, PgTable)) {
      continue;
    }
    const config = getTableConfig(table);
    for (const foreignKey of config.foreignKeys) {
      assert.equal(
        foreignKey.onDelete,
        allowed[foreignKey.getName()] ?? 'restrict',
        foreignKey.getName(),
      );
    }
    for (const column of config.columns) {
      assert.notEqual(column.getSQLType(), 'jsonb', column.name);
    }
  }
});

test('DC-67 search text, chunk and indexed edition carry their constraints and GIN indexes', () => {
  assert.ok(
    constraintNames(tables.collectionSearchText).indexes.includes(
      'collection_search_text_trgm_idx',
    ),
  );
  const chunk = constraintNames(tables.collectionSearchChunk);
  assert.ok(chunk.indexes.includes('collection_search_chunk_tsv_idx'));
  assert.deepEqual(chunk.foreignKeys, [
    'collection_search_chunk_collection_id_text_id_fkey',
  ]);
  const pin = constraintNames(tables.collectionIndexedEdition);
  assert.deepEqual(pin.checks, ['collection_indexed_edition_mode_check']);
  assert.deepEqual(pin.foreignKeys, [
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
  assert.ok(body);
  const reference = body.reference();
  assert.deepEqual(
    reference.columns.map((c) => c.name),
    ['collection_id', 'body_text_id'],
  );
  assert.equal(getTableConfig(reference.foreignTable).name, 'stored_text');
  assert.deepEqual(
    reference.foreignColumns.map((c) => c.name),
    ['scope_id', 'id'],
  );
  assert.ok(
    constraintNames(tables.collectionDocumentVersion).indexes.includes(
      'collection_document_version_body_text_idx',
    ),
  );
});
