import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import * as tables from '../../src/db/tables.js';

const columns = (table: PgTable) =>
  getTableConfig(table)
    .columns.map((column) => column.name)
    .sort();

test('seven relations with the specified columns', () => {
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
          'creative_defaults',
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
  ]);
  assert.equal(expected.size, 7);
  for (const [table, [name, cols]] of expected) {
    assert.equal(getTableConfig(table).name, name);
    assert.deepEqual(columns(table), cols);
  }
});

test('no current-head column on the root; head is the maximum revision', () => {
  const root = columns(tables.storytellerProfile);
  assert.ok(!root.some((name) => /head|current|revision|owner/.test(name)));
});

test('revision is unique per profile and the revision-skill key covers both columns', () => {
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

test('builtin_key presence, role and digest shape are database checks', () => {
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
  assert.ok(
    names(tables.storytellerProfileRevision).includes(
      'storyteller_profile_revision_creative_defaults_check',
    ),
  );
});
