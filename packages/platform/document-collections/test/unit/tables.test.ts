import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import * as tables from '../../src/db/tables.js';

const shape = Object.fromEntries(
  Object.values(tables)
    .filter((value) => typeof value === 'object' && !Array.isArray(value))
    .map((table) => {
      const config = getTableConfig(
        table as Parameters<typeof getTableConfig>[0],
      );
      return [config.name, config.columns.map((column) => column.name)];
    }),
);

test('the eight tables and their columns match the literal list', () => {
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
    document_body: ['sha256', 'text', 'utf8_bytes'],
    document_search_chunk: [
      'body_sha256',
      'chunk_ordinal',
      'start_cp',
      'end_cp',
      'tsv',
    ],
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
      'body_sha256',
    ],
    collection_grant: ['collection_id', 'user_id', 'role', 'created_at'],
  });
});

test('every foreign key is RESTRICT and no typed field is jsonb', () => {
  for (const table of Object.values(tables)) {
    if (typeof table !== 'object' || Array.isArray(table)) continue;
    const config = getTableConfig(
      table as Parameters<typeof getTableConfig>[0],
    );
    for (const foreignKey of config.foreignKeys) {
      assert.equal(foreignKey.onDelete, 'restrict', foreignKey.getName());
    }
    for (const column of config.columns) {
      assert.notEqual(column.getSQLType(), 'jsonb', column.name);
    }
  }
});

test('the search chunk and body tables carry their GIN indexes', () => {
  const names = (table: Parameters<typeof getTableConfig>[0]) =>
    getTableConfig(table).indexes.map((index) => index.config.name);
  assert.ok(
    names(tables.documentSearchChunk).includes('document_search_chunk_tsv_idx'),
  );
  assert.ok(names(tables.documentBody).includes('document_body_text_trgm_idx'));
});
