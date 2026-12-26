import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as tables from '@offscreen/storyteller/db';
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';

// The built table declarations, through the package's own export map.

const columns = (table: PgTable) =>
  getTableConfig(table)
    .columns.map((column) => column.name)
    .sort();

test('STL-1 eight relations with the specified columns', () => {
  const expected = new Map<PgTable, [string, string[]]>([
    [
      tables.storytellerProfile,
      [
        'storyteller_profile',
        ['builtin_key', 'created_at', 'id', 'is_archived', 'is_public', 'kind'],
      ],
    ],
    [
      tables.storytellerProfileRevision,
      [
        'storyteller_profile_revision',
        [
          'body',
          'body_sha256',
          'created_at',
          'created_by',
          'description',
          'id',
          'name',
          'presentation',
          'profile_id',
          'revision',
        ],
      ],
    ],
    [
      tables.storytellerProfileMember,
      [
        'storyteller_profile_member',
        ['created_at', 'profile_id', 'role', 'user_id'],
      ],
    ],
    [
      tables.storytellerProfileReceipt,
      [
        'storyteller_profile_receipt',
        [
          'action',
          'actor_id',
          'created_at',
          'id',
          'profile_id',
          'request_digest',
          'request_key',
          'result_profile_id',
          'result_revision_id',
        ],
      ],
    ],
    [
      tables.skillVersion,
      [
        'skill_version',
        ['created_at', 'digest', 'id', 'name', 'tree', 'version'],
      ],
    ],
    [
      tables.skillBlob,
      ['skill_blob', ['content', 'created_at', 'hash', 'mime_type', 'size']],
    ],
    [
      tables.storytellerProfileRevisionSkill,
      [
        'storyteller_profile_revision_skill',
        ['profile_revision_id', 'skill_version_id'],
      ],
    ],
    [
      tables.storytellerBuiltinRelease,
      [
        'storyteller_builtin_release',
        [
          'created_at',
          'manifest_digest',
          'operator',
          'profile_id',
          'revision_id',
          'source_ref',
          'source_sequence',
        ],
      ],
    ],
  ]);
  assert.equal(expected.size, 8);
  for (const [table, [name, cols]] of expected) {
    assert.equal(getTableConfig(table).name, name);
    assert.deepEqual(columns(table), cols);
  }
});

test('STL-80 no current-head column on the root; head is the maximum revision', () => {
  const root = columns(tables.storytellerProfile);
  assert.ok(!root.some((name) => /head|current|revision|owner/.test(name)));
});

test('STL-74 STL-80 revision is unique per profile and the revision-skill key covers both columns', () => {
  const revision = getTableConfig(tables.storytellerProfileRevision);
  assert.ok(
    revision.uniqueConstraints.some(
      (u) => u.columns.map((c) => c.name).join() === 'profile_id,revision',
    ),
  );
  const link = getTableConfig(tables.storytellerProfileRevisionSkill);
  assert.deepEqual(
    link.primaryKeys[0]?.columns.map((c) => c.name),
    ['profile_revision_id', 'skill_version_id'],
  );
  assert.equal(link.foreignKeys.length, 2);
});

test('STL-14 STL-43 builtin_key presence, role and digest shape are database checks', () => {
  const names = (table: PgTable) =>
    getTableConfig(table).checks.map((c) => c.name);
  assert.ok(
    names(tables.storytellerProfile).includes(
      'storyteller_profile_builtin_key_check',
    ),
  );
  assert.ok(
    names(tables.storytellerProfileMember).includes(
      'storyteller_profile_member_role_check',
    ),
  );
  assert.ok(
    names(tables.storytellerProfileRevision).includes(
      'storyteller_profile_revision_body_sha256_check',
    ),
  );
});

test('STL-23 STL-32 builtin release keys and checks are named in the schema', () => {
  const release = getTableConfig(tables.storytellerBuiltinRelease);
  assert.equal(
    release.primaryKeys[0]?.name,
    'storyteller_builtin_release_pkey',
  );
  assert.deepEqual(
    release.primaryKeys[0].columns.map((c) => c.name),
    ['profile_id', 'source_sequence'],
  );
  const fkNames = release.foreignKeys.map((f) => f.getName()).sort();
  assert.deepEqual(fkNames, [
    'storyteller_builtin_release_profile_id_fkey',
    'storyteller_builtin_release_profile_revision_fkey',
  ]);
  for (const fk of release.foreignKeys) {
    assert.equal(fk.onDelete, 'restrict', fk.getName());
    assert.equal(fk.onUpdate, 'restrict', fk.getName());
  }
  const revisionFk = release.foreignKeys.find(
    (f) => f.getName() === 'storyteller_builtin_release_profile_revision_fkey',
  );
  assert.ok(revisionFk);
  assert.deepEqual(
    revisionFk.reference().columns.map((c) => c.name),
    ['profile_id', 'revision_id'],
  );
  assert.deepEqual(
    revisionFk.reference().foreignColumns.map((c) => c.name),
    ['profile_id', 'id'],
  );
  const checkNames = release.checks.map((c) => c.name).sort();
  assert.deepEqual(checkNames, [
    'storyteller_builtin_release_manifest_digest_check',
    'storyteller_builtin_release_operator_check',
    'storyteller_builtin_release_source_ref_check',
    'storyteller_builtin_release_source_sequence_check',
  ]);
});

test('STL-32 no foreign key of the eight tables cascades a delete or an update', () => {
  const keys = Object.values(tables)
    .filter((each) => is(each, PgTable))
    .flatMap((table) => getTableConfig(table).foreignKeys);
  assert.equal(keys.length, 9);
  for (const key of keys) {
    assert.equal(key.onDelete, 'restrict', key.getName());
    assert.equal(key.onUpdate, 'restrict', key.getName());
  }
});
