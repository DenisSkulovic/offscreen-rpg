import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { is, Relations } from 'drizzle-orm';
import { getTableConfig, PgTable, pgTable, integer } from 'drizzle-orm/pg-core';
import {
  accountRelations as registryAccountRelations,
  sessionRelations as registrySessionRelations,
  userRelations as registryUserRelations,
} from '../src/registry/auth.js';
import * as admin from '../src/registry/admin.js';
import * as auth from '../src/registry/auth.js';
import * as campaignAuthority from '../src/registry/campaign-authority.js';
import * as outbox from '../src/registry/outbox.js';
import * as qa from '../src/registry/qa.js';
import * as library from '../src/registry/library.js';
import * as inference from '../src/registry/inference.js';
import * as story from '../src/registry/story.js';
import * as storyExecution from '../src/registry/story-execution.js';
import * as registry from '../src/registry/index.js';
import {
  accountRelations as sourceAccountRelations,
  sessionRelations as sourceSessionRelations,
  userRelations as sourceUserRelations,
} from '@offscreen/identity-persistence/auth';
import { canonicalSnapshotDigest } from '../src/canonical-snapshot.js';
import * as sourceLibrary from '../src/retired-schema/library/index.js';

const ORIGIN_SHA = '7033f654091a4fc66c7de6b0dce37e2b8fb504c1';

const BASELINE_DIGEST =
  '1958c5f5dd8d31ff703fe3a8cce383e829900f9abc4a60d5c8d29eed0de34bad';

const AUTH_RELATION_EXPORTS = [
  'userRelations',
  'sessionRelations',
  'accountRelations',
] as const;

const LIBRARY_TABLE_EXPORTS = [
  'libraryScope',
  'libraryCollection',
  'libraryRoot',
  'libraryMemberSlot',
  'libraryMemberVersion',
  'libraryRelease',
  'libraryAttachmentSet',
  'libraryAttachment',
  'libraryAttachmentGrant',
  'libraryStage',
  'libraryMutation',
  'libraryArtifactVersion',
  'libraryActiveArtifact',
  'librarySeal',
  'libraryPreparation',
  'libraryAdoption',
  'libraryOpeningPreparation',
  'libraryReferencePreparation',
  'libraryFixtureBudget',
  'libraryBudgetCharge',
] as const;

const LIBRARY_TERMINAL_TABLES = [
  'public.library_active_artifact',
  'public.library_adoption',
  'public.library_artifact_version',
  'public.library_attachment',
  'public.library_attachment_grant',
  'public.library_attachment_set',
  'public.library_budget_charge',
  'public.library_collection',
  'public.library_fixture_budget',
  'public.library_member_slot',
  'public.library_member_version',
  'public.library_mutation',
  'public.library_opening_preparation',
  'public.library_preparation',
  'public.library_reference_preparation',
  'public.library_release',
  'public.library_root',
  'public.library_scope',
  'public.library_seal',
  'public.library_stage',
] as const;

const MIGRATION_JOURNAL_DIGEST =
  '5a3d3abd9cf801cb7d704810957dd2f27e018e180617e5f0da069053e22b9e5f';

const MIGRATION_TERMINAL_TAG = '0029_campaign_authority_e1';

const fixturePath = path.resolve('test/fixtures/schema-baseline.json');
function loadBaseline(): Record<string, unknown> {
  return JSON.parse(readFileSync(fixturePath, 'utf8')) as Record<string, unknown>;
}

function terminalNames(): string[] {
  const meta = path.resolve('../../packages/foundation/db/migrations/meta');
  const journal = JSON.parse(readFileSync(path.join(meta, '_journal.json'), 'utf8'));
  const idx = journal.entries.at(-1).idx;
  const terminal = JSON.parse(readFileSync(path.join(meta, `${String(idx).padStart(4, '0')}_snapshot.json`), 'utf8'));
  return Object.keys(terminal.tables).sort();
}

function collectTables(moduleNs: Record<string, unknown>): Map<string, PgTable> {
  const tables = new Map<string, PgTable>();
  for (const [name, value] of Object.entries(moduleNs)) {
    if (is(value, PgTable)) tables.set(name, value);
  }
  return tables;
}

function assertRegistry(
  partitions: readonly Record<string, unknown>[],
  root: Record<string, unknown>,
  expectedNames: readonly string[],
): void {
  const exports = new Map<string, PgTable>();
  const names = new Set<string>();
  for (const partition of partitions) {
    for (const [name, table] of collectTables(partition)) {
      const cfg = getTableConfig(table);
      const qualified = `${cfg.schema ?? 'public'}.${cfg.name}`;
      assert.ok(!exports.has(name), `duplicate registry export ${name}`);
      assert.ok(!names.has(qualified), `duplicate qualified name ${qualified}`);
      exports.set(name, table);
      names.add(qualified);
    }
  }
  const rootTables = collectTables(root);
  assert.deepEqual([...rootTables.keys()].sort(), [...exports.keys()].sort(), 'root/partition export inventory mismatch');
  for (const [name, table] of exports) {
    assert.equal(rootTables.get(name), table, `root export object identity mismatch: ${name}`);
  }
  assert.deepEqual([...names].sort(), [...expectedNames].sort(), 'terminal/registry table inventory mismatch');
}

const partitions = [auth, story, storyExecution, admin, qa, outbox, library, inference, campaignAuthority];

test('actual explicit registry and root exports match rolling terminal identity', () => {
  assertRegistry(partitions, registry, terminalNames());
});

test('duplicate, omitted, unexpected and shadowed table exports are refused', () => {
  const expected = terminalNames();
  assert.throws(() => assertRegistry([...partitions, { duplicateUser: auth.user }], registry, expected), /duplicate qualified name/);
  const { user: omitted, ...withoutUser } = auth;
  assert.equal(omitted, auth.user);
  const { user: omittedRoot, ...withoutRootUser } = registry;
  assert.equal(omittedRoot, auth.user);
  assert.throws(() => assertRegistry([withoutUser, story, storyExecution, admin, qa, outbox, library, inference, campaignAuthority], registry, expected), /root\/partition/);
  assert.throws(() => assertRegistry([withoutUser, story, storyExecution, admin, qa, outbox, library, inference, campaignAuthority], withoutRootUser, expected), /terminal\/registry/);
  const extra = pgTable('dbf_guard_unexpected', { id: integer('id').primaryKey() });
  assert.throws(() => assertRegistry([...partitions, { extra }], { ...registry, extra }, expected), /terminal\/registry/);
  assert.throws(() => assertRegistry(partitions, { ...registry, user: extra }, expected), /root export object identity/);
});

test('frozen synthetic baseline digest matches origin capture', () => {
  const baseline = loadBaseline();
  assert.equal(canonicalSnapshotDigest(baseline), BASELINE_DIGEST);
  assert.equal(ORIGIN_SHA, '7033f654091a4fc66c7de6b0dce37e2b8fb504c1');
});

test('library table exports are identical to retired-schema library persistence', () => {
  for (const name of LIBRARY_TABLE_EXPORTS) {
    assert.equal(library[name], sourceLibrary[name], `${name} object identity mismatch`);
  }
});

test('library path columns use text COLLATE "C"', () => {
  const sqlType = (table: unknown, column: string) =>
    getTableConfig(table as never).columns.find((c) => c.name === column)?.getSQLType();
  assert.equal(sqlType(library.libraryMemberSlot, 'path'), 'text COLLATE "C"');
  assert.equal(sqlType(library.libraryArtifactVersion, 'target_path'), 'text COLLATE "C"');
  assert.equal(sqlType(library.libraryActiveArtifact, 'target_path'), 'text COLLATE "C"');
});

test('library registry partition exposes exactly the twenty D02 tables', () => {
  const partitionTables = collectTables(library);
  assert.equal(partitionTables.size, LIBRARY_TABLE_EXPORTS.length);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...LIBRARY_TABLE_EXPORTS].sort(),
  );
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual([...qualified].sort(), [...LIBRARY_TERMINAL_TABLES].sort());
});

test('fixture authority tables are absent from registry and terminal snapshot', () => {
  const terminal = terminalNames();
  for (const qualified of terminal) {
    assert.ok(
      !/^public\.fixture_/.test(qualified),
      `terminal snapshot must not contain fixture table ${qualified}`,
    );
  }
  for (const partition of partitions) {
    for (const table of collectTables(partition).values()) {
      const cfg = getTableConfig(table);
      assert.ok(
        !cfg.name.startsWith('fixture_'),
        `registry export must not reference fixture table ${cfg.name}`,
      );
    }
  }
  const rootTables = collectTables(registry);
  for (const table of rootTables.values()) {
    const cfg = getTableConfig(table);
    assert.ok(
      !cfg.name.startsWith('fixture_'),
      `root registry must not reference fixture table ${cfg.name}`,
    );
  }
});

test('migration journal on this branch is unchanged', () => {
  const journalPath = path.resolve('../../packages/foundation/db/migrations/meta/_journal.json');
  const journalText = readFileSync(journalPath, 'utf8');
  const digest = createHash('sha256').update(journalText).digest('hex');
  assert.equal(digest, MIGRATION_JOURNAL_DIGEST);
  const journal = JSON.parse(journalText) as { entries: { tag: string }[] };
  assert.equal(journal.entries.length, 30);
  assert.equal(journal.entries.at(-1)?.tag, MIGRATION_TERMINAL_TAG);
});

test('auth relation exports are identical to @offscreen/identity-persistence/auth', () => {
  for (const name of AUTH_RELATION_EXPORTS) {
    const value = auth[name];
    assert.ok(is(value, Relations), `${name} is not Relations`);
  }
  assert.equal(registryUserRelations, sourceUserRelations);
  assert.equal(registrySessionRelations, sourceSessionRelations);
  assert.equal(registryAccountRelations, sourceAccountRelations);
  assert.equal(registry.userRelations, sourceUserRelations);
  assert.equal(registry.sessionRelations, sourceSessionRelations);
  assert.equal(registry.accountRelations, sourceAccountRelations);
});

test('mutating a copied snapshot table name breaks the baseline digest', () => {
  const copy = structuredClone(loadBaseline()) as {
    tables: Record<string, Record<string, unknown>>;
  };
  const firstKey = Object.keys(copy.tables).sort()[0]!;
  copy.tables[firstKey]!.name = 'mutated_table_name';
  assert.notEqual(canonicalSnapshotDigest(copy), BASELINE_DIGEST);
});

test('mutating a copied snapshot column default breaks the baseline digest', () => {
  const copy = structuredClone(loadBaseline()) as {
    tables: Record<string, Record<string, unknown>>;
  };
  const firstKey = Object.keys(copy.tables).sort()[0]!;
  const table = copy.tables[firstKey]! as {
    columns: Record<string, { default?: unknown }>;
  };
  const colKey = Object.keys(table.columns).sort()[0]!;
  table.columns[colKey]!.default = 'mutated_default';
  assert.notEqual(canonicalSnapshotDigest(copy), BASELINE_DIGEST);
});

test('mutating a copied snapshot foreign key breaks the baseline digest', () => {
  const copy = structuredClone(loadBaseline()) as {
    tables: Record<string, { foreignKeys: Record<string, unknown> }>;
  };
  const withFk = Object.entries(copy.tables).find(
    ([, t]) => Object.keys(t.foreignKeys ?? {}).length > 0,
  );
  assert.ok(withFk, 'expected at least one table with foreign keys');
  const [, table] = withFk;
  const fkKey = Object.keys(table.foreignKeys).sort()[0]!;
  (table.foreignKeys[fkKey] as { tableFrom: string }).tableFrom =
    'mutated_from_table';
  assert.notEqual(canonicalSnapshotDigest(copy), BASELINE_DIGEST);
});