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

test('the ten tables and their columns match the literal list', () => {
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
    collection_content: [
      'collection_id',
      'digest',
      'encoding',
      'base_digest',
      'depth',
      'chain_bytes',
      'byte_length',
      'payload',
    ],
    collection_search_text: ['collection_id', 'digest', 'text', 'utf8_bytes'],
    collection_search_chunk: [
      'collection_id',
      'digest',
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
      'body_sha256',
    ],
    collection_grant: ['collection_id', 'user_id', 'role', 'created_at'],
  });
});

const configOf = (table: unknown) =>
  getTableConfig(table as Parameters<typeof getTableConfig>[0]);
const constraintNames = (table: unknown) => {
  const config = configOf(table);
  return {
    checks: config.checks.map((c) => c.name),
    foreignKeys: config.foreignKeys.map((f) => f.getName()),
    indexes: config.indexes.map((i) => i.config.name),
    primaryKeys: config.primaryKeys.map((p) => p.getName()),
  };
};

test('every foreign key is RESTRICT, except the base (NO ACTION) and the chunk cascade, and no typed field is jsonb', () => {
  const allowed: Record<string, string> = {
    collection_content_base_fkey: 'no action',
    collection_search_chunk_text_fkey: 'cascade',
  };
  for (const table of Object.values(tables)) {
    if (typeof table !== 'object' || Array.isArray(table)) {
      continue;
    }
    const config = configOf(table);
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

test('collection_content names its constraints and indexes', () => {
  const names = constraintNames(tables.collectionContent);
  assert.deepEqual(names.primaryKeys, ['collection_content_pkey']);
  assert.deepEqual(names.foreignKeys.sort(), [
    'collection_content_base_fkey',
    'collection_content_collection_id_fkey',
  ]);
  assert.deepEqual(names.indexes, ['collection_content_base_idx']);
  for (const check of [
    'digest',
    'encoding',
    'delta_base',
    'root_depth',
    'depth',
    'chain_bytes',
    'byte_length',
  ]) {
    assert.ok(
      names.checks.includes(`collection_content_${check}_check`),
      check,
    );
  }
});

test('search text, chunk and indexed edition carry their constraints and GIN indexes', () => {
  assert.ok(
    constraintNames(tables.collectionSearchText).indexes.includes(
      'collection_search_text_trgm_idx',
    ),
  );
  const chunk = constraintNames(tables.collectionSearchChunk);
  assert.ok(chunk.indexes.includes('collection_search_chunk_tsv_idx'));
  assert.deepEqual(chunk.foreignKeys, ['collection_search_chunk_text_fkey']);
  const pin = constraintNames(tables.collectionIndexedEdition);
  assert.deepEqual(pin.checks, ['collection_indexed_edition_mode_check']);
  assert.deepEqual(pin.foreignKeys, [
    'collection_indexed_edition_edition_fkey',
  ]);
});

test('DC-69 a version body reference is scoped to its own collection', () => {
  const version = configOf(tables.collectionDocumentVersion);
  const body = version.foreignKeys.find(
    (f) => f.getName() === 'collection_document_version_body_sha256_fkey',
  );
  assert.ok(body);
  const reference = body.reference();
  assert.deepEqual(
    reference.columns.map((c) => c.name),
    ['collection_id', 'body_sha256'],
  );
  assert.equal(
    getTableConfig(reference.foreignTable).name,
    'collection_content',
  );
  assert.deepEqual(
    reference.foreignColumns.map((c) => c.name),
    ['collection_id', 'digest'],
  );
  assert.ok(
    constraintNames(tables.collectionDocumentVersion).indexes.includes(
      'collection_document_version_body_sha256_idx',
    ),
  );
});
