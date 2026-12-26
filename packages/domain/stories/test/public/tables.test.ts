import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'vitest';
import * as tables from '@offscreen/stories/db';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';

// The built table declarations, through the package's own export map.

const cfg = (table: PgTable) => getTableConfig(table);

test('STY-2 five relations', () => {
  const names = [
    tables.story,
    tables.storyMember,
    tables.storyConfiguration,
    tables.storyConfigurationReference,
    tables.storyReceipt,
  ].map((t) => cfg(t).name);
  assert.deepEqual(names, [
    'story',
    'story_member',
    'story_configuration',
    'story_configuration_reference',
    'story_receipt',
  ]);
});

test('STY-12 no table has a column for the preset or template a text came from', () => {
  for (const table of [
    tables.story,
    tables.storyMember,
    tables.storyConfiguration,
    tables.storyConfigurationReference,
    tables.storyReceipt,
  ]) {
    for (const { name } of cfg(table).columns) {
      assert.doesNotMatch(name, /origin|preset|template/, name);
    }
  }
});

test('STY-13 named constraints are present', () => {
  const expected: [PgTable, string[]][] = [
    [
      tables.story,
      [
        'story_managed_collection_id_key',
        'story_managed_collection_id_fkey',
        'story_lifecycle_check',
      ],
    ],
    [
      tables.storyMember,
      ['story_member_story_id_user_id_key', 'story_member_story_id_fkey'],
    ],
    [
      tables.storyConfiguration,
      [
        'story_configuration_pkey',
        'story_configuration_profile_revision_fkey',
        'story_configuration_direction_check',
        'story_configuration_storyteller_prompt_check',
      ],
    ],
    [
      tables.storyConfigurationReference,
      [
        'story_configuration_reference_pkey',
        'story_configuration_reference_alias_key',
        'story_configuration_reference_configuration_fkey',
        'story_configuration_reference_edition_fkey',
        'story_configuration_reference_alias_check',
      ],
    ],
    [
      tables.storyReceipt,
      [
        'story_receipt_pkey',
        'story_receipt_story_id_fkey',
        'story_receipt_action_check',
        'story_receipt_digest_check',
      ],
    ],
  ];
  for (const [table, names] of expected) {
    const c = cfg(table);
    const present = new Set([
      ...c.uniqueConstraints.map((u) => u.name ?? ''),
      ...c.foreignKeys.map((f) => f.getName()),
      ...c.checks.map((k) => k.name),
      ...c.primaryKeys.map((p) => p.getName()),
    ]);
    for (const name of names) {
      assert.ok(present.has(name), name);
    }
  }
});

test('STY-40 composite keys and restrict-only foreign keys', () => {
  const ref = cfg(tables.storyConfigurationReference);
  assert.deepEqual(
    ref.primaryKeys[0]?.columns.map((c) => c.name),
    ['story_id', 'configuration_revision', 'collection_id'],
  );
  const profile = cfg(tables.storyConfiguration).foreignKeys.find(
    (f) => f.getName() === 'story_configuration_profile_revision_fkey',
  );
  assert.deepEqual(
    profile?.reference().columns.map((c) => c.name),
    ['profile_id', 'profile_revision_id'],
  );
  assert.deepEqual(
    profile.reference().foreignColumns.map((c) => c.name),
    ['profile_id', 'id'],
  );
  for (const table of [
    tables.story,
    tables.storyMember,
    tables.storyConfiguration,
    tables.storyConfigurationReference,
    tables.storyReceipt,
  ]) {
    for (const fk of cfg(table).foreignKeys) {
      assert.equal(fk.onDelete, 'restrict', fk.getName());
    }
  }
});

test('STY-8 a configuration holds the direction, the profile pin, the storyteller prompt and nothing else that shapes the writing', () => {
  const config = cfg(tables.storyConfiguration);
  assert.deepEqual(config.columns.map((c) => c.name).sort(), [
    'created_at',
    'direction',
    'profile_id',
    'profile_revision_id',
    'revision',
    'story_id',
    'storyteller_prompt',
  ]);
  for (const { name } of config.checks) {
    assert.doesNotMatch(name, /setting|template|prepared|origin/, name);
  }
});

test('STY-40 story has no foreign key from current_configuration_revision', () => {
  const fks = cfg(tables.story).foreignKeys.map((f) =>
    f
      .reference()
      .columns.map((c) => c.name)
      .join(),
  );
  assert.deepEqual(fks, ['managed_collection_id']);
});

test('STY-2 no deep import of another package src', () => {
  const root = join(process.cwd(), 'src');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) {
        walk(path);
      } else if (path.endsWith('.ts')) {
        files.push(path);
      }
    }
  };
  walk(root);
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.doesNotMatch(
      readFileSync(file, 'utf8'),
      /@offscreen\/[\w-]+\/(src|dist)\b/,
      file,
    );
  }
});
