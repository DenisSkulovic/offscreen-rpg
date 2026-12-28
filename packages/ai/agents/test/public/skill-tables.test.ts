import assert from 'node:assert/strict';
import * as tables from '@offscreen/agents/db';
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { test } from 'vitest';

// The skill tables as consumers declare keys to them, through the package's own export map.

test('AGT-190 AGT-191 the skill tables keep their names and columns', () => {
  for (const [table, name, columns] of [
    [
      tables.skillVersion,
      'skill_version',
      ['created_at', 'digest', 'id', 'name', 'tree', 'version'],
    ],
    [
      tables.skillBlob,
      'skill_blob',
      ['content', 'created_at', 'hash', 'mime_type', 'size'],
    ],
  ] as const) {
    assert.ok(is(table, PgTable));
    const config = getTableConfig(table);
    assert.equal(config.name, name);
    assert.deepEqual(
      config.columns.map((column) => column.name).sort(),
      columns,
    );
  }
});

test('AGT-190 a digest and a numbered name are each held once', () => {
  assert.deepEqual(
    getTableConfig(tables.skillVersion)
      .uniqueConstraints.map((constraint) => constraint.getName())
      .sort(),
    ['skill_version_digest_key', 'skill_version_name_version_key'],
  );
});
