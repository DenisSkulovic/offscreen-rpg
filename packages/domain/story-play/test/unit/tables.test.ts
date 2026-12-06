import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import * as tables from '../../src/db/tables.js';
import * as pkg from '../../src/index.js';

const cfg = (table: PgTable) => getTableConfig(table);
const constraintNames = (table: PgTable) => {
  const c = cfg(table);
  return new Set<string>([
    ...c.uniqueConstraints.map((u) => u.name ?? ''),
    ...c.foreignKeys.map((f) => f.getName()),
    ...c.checks.map((k) => k.name),
    ...c.primaryKeys.map((p) => p.getName()),
    ...c.indexes.map((i) => i.config.name ?? ''),
  ]);
};

test('nine relations', () => {
  assert.deepEqual(
    [
      tables.storyPlayAdmission,
      tables.storyPlayAttempt,
      tables.storyPlayCommand,
      tables.storyPlayContent,
      tables.workingSet,
      tables.workingFile,
      tables.workingReceipt,
      tables.storyPlayWorkingRevision,
      tables.storyPlayToolEffect,
    ].map((t) => cfg(t).name),
    [
      'story_play_admission',
      'story_play_attempt',
      'story_play_command',
      'story_play_content',
      'working_set',
      'working_file',
      'working_receipt',
      'story_play_working_revision',
      'story_play_tool_effect',
    ],
  );
});

test('named constraints are present', () => {
  const expected: [PgTable, string[]][] = [
    [
      tables.storyPlayAdmission,
      [
        'story_play_admission_story_id_base_sequence_key',
        'story_play_admission_publication_key',
        'story_play_admission_configuration_fkey',
        'story_play_admission_base_zero_check',
        'story_play_admission_base_kind_check',
        'story_play_admission_opening_policy_check',
        'story_play_admission_opening_block_check',
        'story_play_admission_chosen_option_check',
      ],
    ],
    [
      tables.storyPlayAttempt,
      [
        'story_play_attempt_admission_id_ordinal_key',
        'story_play_attempt_id_admission_id_key',
        'story_play_attempt_one_live_key',
        'story_play_attempt_status_check',
      ],
    ],
    [
      tables.storyPlayCommand,
      ['story_play_command_pkey', 'story_play_command_kind_check'],
    ],
    [
      tables.storyPlayContent,
      [
        'story_play_content_pkey',
        'story_play_content_base_fkey',
        'story_play_content_base_idx',
        'story_play_content_payload_erased_check',
        'story_play_content_delta_base_check',
        'story_play_content_class_check',
      ],
    ],
    [
      tables.workingSet,
      ['working_set_attempt_id_key', 'working_set_base_edition_fkey'],
    ],
    [tables.workingFile, ['working_file_pkey', 'working_file_live_path_key']],
    [tables.workingReceipt, ['working_receipt_pkey']],
    [
      tables.storyPlayWorkingRevision,
      [
        'story_play_working_revision_pkey',
        'story_play_working_revision_content_fkey',
        'story_play_working_revision_content_digest_check',
      ],
    ],
    [
      tables.storyPlayToolEffect,
      ['story_play_tool_effect_pkey', 'story_play_tool_effect_status_check'],
    ],
  ];
  for (const [table, names] of expected) {
    const present = constraintNames(table);
    for (const name of names) assert.ok(present.has(name), name);
  }
});

test('publication columns are generated and referenced by a unique key', () => {
  const a = tables.storyPlayAdmission;
  // drizzle-kit renders `generated.type === 'always'` as GENERATED ALWAYS AS (...) STORED.
  for (const col of [
    a.publicationSequence,
    a.publicationKind,
    a.publicationProvenance,
  ])
    assert.equal(col.generated?.type, 'always');
  const key = cfg(a).uniqueConstraints.find(
    (u) => u.name === 'story_play_admission_publication_key',
  );
  assert.deepEqual(
    key?.columns.map((c) => c.name),
    [
      'id',
      'story_id',
      'publication_sequence',
      'publication_kind',
      'publication_provenance',
    ],
  );
});

test('attempt unique key and one-live partial index', () => {
  const t = cfg(tables.storyPlayAttempt);
  const key = t.uniqueConstraints.find(
    (u) => u.name === 'story_play_attempt_id_admission_id_key',
  );
  assert.deepEqual(
    key?.columns.map((c) => c.name),
    ['id', 'admission_id'],
  );
  const live = t.indexes.find(
    (i) => i.config.name === 'story_play_attempt_one_live_key',
  );
  assert.equal(live?.config.unique, true);
  assert.ok(live?.config.where);
});

test('content delta base is same-story NO ACTION; no root-depth check', () => {
  const c = cfg(tables.storyPlayContent);
  const fk = c.foreignKeys.find(
    (f) => f.getName() === 'story_play_content_base_fkey',
  );
  assert.equal(fk?.onDelete, 'no action');
  assert.deepEqual(
    fk?.reference().columns.map((x) => x.name),
    ['story_id', 'base_digest'],
  );
  assert.ok(
    !c.checks.some((k) => k.name.includes('root_depth')),
    'tombstones carry no root-depth check',
  );
});

test('working file has no body column and a live-only partial unique path', () => {
  const f = cfg(tables.workingFile);
  const cols = f.columns.map((c) => c.name);
  assert.ok(
    !cols.some((n) => /body|text|content|payload/.test(n)),
    cols.join(),
  );
  assert.ok(cols.includes('current_revision_seq'));
  const idx = f.indexes.find(
    (i) => i.config.name === 'working_file_live_path_key',
  );
  assert.equal(idx?.config.unique, true);
  assert.deepEqual(
    idx?.config.columns.map((c) => ('name' in c ? c.name : '')),
    ['working_set_id', 'area', 'path'],
  );
  assert.ok(idx?.config.where);
});

test('package root exports no operations yet', () => {
  assert.deepEqual(Object.keys(pkg), []);
});
