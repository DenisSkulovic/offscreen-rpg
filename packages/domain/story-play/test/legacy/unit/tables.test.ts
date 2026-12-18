import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import * as tables from '../../../src/legacy/db/tables/index.js';
import * as pkg from '../../../src/legacy/index.js';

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
    for (const name of names) {
      assert.ok(present.has(name), name);
    }
  }
});

test('publication columns are generated and referenced by a unique key', () => {
  const a = tables.storyPlayAdmission;
  // drizzle-kit renders `generated.type === 'always'` as GENERATED ALWAYS AS (...) STORED.
  for (const col of [
    a.publicationSequence,
    a.publicationKind,
    a.publicationProvenance,
  ]) {
    assert.equal(col.generated?.type, 'always');
  }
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
  assert.ok(live);
  assert.equal(live.config.unique, true);
  assert.ok(live.config.where);
});

test('content delta base is same-story NO ACTION; no root-depth check', () => {
  const c = cfg(tables.storyPlayContent);
  const fk = c.foreignKeys.find(
    (f) => f.getName() === 'story_play_content_base_fkey',
  );
  assert.ok(fk);
  assert.equal(fk.onDelete, 'no action');
  assert.deepEqual(
    fk.reference().columns.map((x) => x.name),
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
  assert.ok(idx);
  assert.equal(idx.config.unique, true);
  assert.deepEqual(
    idx.config.columns.map((c) => ('name' in c ? c.name : '')),
    ['working_set_id', 'area', 'path'],
  );
  assert.ok(idx.config.where);
});

test('publication relations, constraints and FKs', () => {
  assert.deepEqual(
    [
      tables.storyPublication,
      tables.storyPublicationDocument,
      tables.storyPublicationAtHand,
      tables.storyRetainedDraft,
    ].map((t) => cfg(t).name),
    [
      'story_publication',
      'story_publication_document',
      'story_publication_at_hand',
      'story_retained_draft',
    ],
  );
  const fkShape = (table: PgTable, name: string) => {
    const fk = cfg(table).foreignKeys.find((f) => f.getName() === name);
    assert.ok(fk, name);
    const r = fk.reference();
    return {
      from: r.columns.map((c) => c.name),
      to: r.foreignColumns.map((c) => c.name),
      table: getTableConfig(r.foreignTable).name,
      onDelete: fk.onDelete,
    };
  };
  assert.deepEqual(
    fkShape(tables.storyPublication, 'story_publication_admission_slot_fkey'),
    {
      from: ['admission_id', 'story_id', 'sequence', 'kind', 'provenance'],
      to: [
        'id',
        'story_id',
        'publication_sequence',
        'publication_kind',
        'publication_provenance',
      ],
      table: 'story_play_admission',
      onDelete: 'restrict',
    },
  );
  assert.deepEqual(
    fkShape(tables.storyPublication, 'story_publication_attempt_fkey'),
    {
      from: ['attempt_id', 'admission_id'],
      to: ['id', 'admission_id'],
      table: 'story_play_attempt',
      onDelete: 'restrict',
    },
  );
  // The admission base FK targets exactly the publication's UNIQUE(story_id, sequence, kind).
  assert.deepEqual(
    fkShape(tables.storyPlayAdmission, 'story_play_admission_base_fkey'),
    {
      from: ['story_id', 'base_sequence', 'base_kind'],
      to: ['story_id', 'sequence', 'kind'],
      table: 'story_publication',
      onDelete: 'restrict',
    },
  );
  const keys = cfg(tables.storyPublication).uniqueConstraints.map((u) => [
    u.name,
    u.columns.map((c) => c.name),
  ]);
  assert.deepEqual(keys, [
    ['story_publication_story_id_sequence_key', ['story_id', 'sequence']],
    ['story_publication_admission_id_key', ['admission_id']],
    [
      'story_publication_story_id_passage_ordinal_key',
      ['story_id', 'passage_ordinal'],
    ],
    [
      'story_publication_story_id_sequence_kind_key',
      ['story_id', 'sequence', 'kind'],
    ],
  ]);
  const expected: [PgTable, string[]][] = [
    [
      tables.storyPublication,
      [
        'story_publication_story_id_fkey',
        'story_publication_prior_fkey',
        'story_publication_kind_check',
        'story_publication_provenance_check',
        'story_publication_attempt_provenance_check',
        'story_publication_foundation_passage_check',
        'story_publication_passage_columns_check',
        'story_publication_prepared_release_check',
      ],
    ],
    [
      tables.storyPublicationDocument,
      [
        'story_publication_document_pkey',
        'story_publication_document_publication_id_fkey',
        'story_publication_document_role_check',
      ],
    ],
    [
      tables.storyPublicationAtHand,
      [
        'story_publication_at_hand_pkey',
        'story_publication_at_hand_publication_id_fkey',
        'story_publication_at_hand_ordinal_check',
      ],
    ],
    [
      tables.storyRetainedDraft,
      [
        'story_retained_draft_story_id_fkey',
        'story_retained_draft_content_fkey',
        'story_retained_draft_active_idx',
      ],
    ],
  ];
  for (const [table, names] of expected) {
    const present = constraintNames(table);
    for (const name of names) {
      assert.ok(present.has(name), name);
    }
  }
  // The at-hand and document relations carry no disclosure column (shared contracts §6).
  for (const t of [
    tables.storyPublicationDocument,
    tables.storyPublicationAtHand,
  ]) {
    assert.ok(!cfg(t).columns.some((c) => c.name === 'disclosure'));
  }
  // kind and provenance are text, the type of the admission's generated columns.
  const p = tables.storyPublication;
  assert.equal(
    p.kind.dataType,
    tables.storyPlayAdmission.publicationKind.dataType,
  );
  assert.equal(
    p.provenance.dataType,
    tables.storyPlayAdmission.publicationProvenance.dataType,
  );
});

test('step relation and attempt execution columns', () => {
  const present = constraintNames(tables.storyPlayStep);
  for (const name of [
    'story_play_step_pkey',
    'story_play_step_attempt_id_fkey',
    'story_play_step_result_content_fkey',
    'story_play_step_attempt_id_ordinal_key',
    'story_play_step_usage_attempt_id_key',
    'story_play_step_physical_dispatch_key_key',
    'story_play_step_status_check',
    'story_play_step_ordinal_check',
    'story_play_step_unreserved_check',
    'story_play_step_dispatch_key_check',
    'story_play_step_result_check',
  ]) {
    assert.ok(present.has(name), name);
  }
  assert.deepEqual(
    cfg(tables.storyPlayStep).foreignKeys.map((f) => f.onDelete),
    ['restrict', 'restrict'],
  );
  const attempt = cfg(tables.storyPlayAttempt).columns.map((c) => c.name);
  for (const name of [
    'held_reason',
    'failure_code',
    'erasure_pending_at',
    'deadline',
  ]) {
    assert.ok(attempt.includes(name), name);
  }
});

test('package root exports the archive reads, the verified prepared opening and the deployment vocabulary only', () => {
  assert.deepEqual(Object.keys(pkg).sort(), [
    'offscreenDeploymentSchema',
    'publishPreparedOpening',
    'readArchiveDocument',
    'readArchiveDocuments',
    'readDocumentHistory',
    'verifyPreparedRelease',
  ]);
});

test('admission composition digest and attempt start columns', () => {
  const column = (table: PgTable, name: string) =>
    cfg(table).columns.find((c) => c.name === name);
  const digest = column(tables.storyPlayAdmission, 'composition_digest');
  assert.equal(digest?.notNull, false);
  for (const name of [
    'story_play_admission_composition_digest_check',
    'story_play_admission_prepared_composition_check',
  ]) {
    assert.ok(constraintNames(tables.storyPlayAdmission).has(name), name);
  }

  const attempt = tables.storyPlayAttempt;
  assert.equal(column(attempt, 'usage_operation_id')?.notNull, false);
  assert.equal(column(attempt, 'start_state')?.notNull, true);
  assert.equal(column(attempt, 'start_state')?.default, 'pending');
  assert.equal(column(attempt, 'start_requested_at')?.notNull, true);
  assert.equal(column(attempt, 'start_requested_at')?.hasDefault, true);
  assert.deepEqual(
    cfg(attempt)
      .uniqueConstraints.find(
        (u) => u.name === 'story_play_attempt_usage_operation_id_key',
      )
      ?.columns.map((c) => c.name),
    ['usage_operation_id'],
  );
  assert.ok(
    constraintNames(attempt).has('story_play_attempt_start_state_check'),
  );
  const pending = cfg(attempt).indexes.find(
    (i) => i.config.name === 'story_play_attempt_pending_start_idx',
  );
  assert.ok(pending);
  assert.deepEqual(
    pending.config.columns.map((c) => ('name' in c ? c.name : undefined)),
    ['start_state', 'start_requested_at'],
  );
  assert.ok(pending.config.where);
});
