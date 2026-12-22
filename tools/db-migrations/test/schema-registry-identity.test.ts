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
import * as auth from '../src/registry/auth.js';
import * as admin from '../src/registry/admin.js';
import * as adminSource from '@offscreen/admin/db';
import * as usage from '../src/registry/usage.js';
import * as usageSource from '@offscreen/usage/db';
import * as entitlements from '../src/registry/entitlements.js';
import * as entitlementsSource from '@offscreen/entitlements/db';
import * as billing from '../src/registry/billing.js';
import * as billingSource from '@offscreen/billing/db';
import * as storyteller from '../src/registry/storyteller.js';
import * as storytellerSource from '@offscreen/storyteller/db';
import * as collections from '../src/registry/collections.js';
import * as collectionsSource from '@offscreen/document-collections/db';
import * as stories from '../src/registry/stories.js';
import * as storyPlay from '../src/registry/story-play.js';
import * as storyPlaySource from '@offscreen/story-play/db';
import * as storiesSource from '@offscreen/stories/db';
import * as textVersioning from '../src/registry/text-versioning.js';
import * as textVersioningSource from '@offscreen/text-versioning/db';
import * as modelExecution from '../src/registry/model-execution.js';
import * as modelExecutionSource from '@offscreen/model-execution/db';
import * as registry from '../src/registry/index.js';
import {
  accountRelations as sourceAccountRelations,
  sessionRelations as sourceSessionRelations,
  userRelations as sourceUserRelations,
} from '@offscreen/authn/db';
import { canonicalSnapshotDigest } from '../src/canonical-snapshot.js';

const AUTH_TABLE_EXPORTS = [
  'user',
  'session',
  'account',
  'verification',
  'rateLimit',
] as const;

const AUTH_TERMINAL_TABLES = [
  'public.account',
  'public.rate_limit',
  'public.session',
  'public.user',
  'public.verification',
] as const;

const USAGE_TABLE_EXPORTS = [
  'usageAccount',
  'usageAllocation',
  'usageFreezeChange',
  'usageLimit',
  'usageLimitChange',
  'usageLimitWindow',
  'usageMeter',
  'usageMeterDay',
  'usageOperation',
  'usageOperationWindow',
  'usageAttempt',
  'usageSettlement',
  'usageFlag',
] as const;

const USAGE_TERMINAL_TABLES = [
  'public.usage_account',
  'public.usage_allocation',
  'public.usage_attempt',
  'public.usage_flag',
  'public.usage_freeze_change',
  'public.usage_limit',
  'public.usage_limit_change',
  'public.usage_limit_window',
  'public.usage_meter',
  'public.usage_meter_day',
  'public.usage_operation',
  'public.usage_operation_window',
  'public.usage_settlement',
] as const;

const STORYTELLER_TABLE_EXPORTS = [
  'storytellerProfile',
  'storytellerProfileRevision',
  'storytellerProfileMember',
  'storytellerProfileReceipt',
  'storytellerProfileRevisionSkill',
  'storytellerBuiltinRelease',
  'skillVersion',
  'skillBlob',
] as const;

const STORYTELLER_TERMINAL_TABLES = [
  'public.skill_blob',
  'public.skill_version',
  'public.storyteller_builtin_release',
  'public.storyteller_profile',
  'public.storyteller_profile_member',
  'public.storyteller_profile_receipt',
  'public.storyteller_profile_revision',
  'public.storyteller_profile_revision_skill',
] as const;

const COLLECTIONS_TABLE_EXPORTS = [
  'documentCollection',
  'collectionOperation',
  'collectionEdition',
  'collectionDocument',
  'collectionSearchText',
  'collectionSearchChunk',
  'collectionIndexedEdition',
  'collectionDocumentVersion',
  'collectionGrant',
] as const;

const COLLECTIONS_TERMINAL_TABLES = [
  'public.collection_document',
  'public.collection_document_version',
  'public.collection_edition',
  'public.collection_grant',
  'public.collection_indexed_edition',
  'public.collection_operation',
  'public.collection_search_chunk',
  'public.collection_search_text',
  'public.document_collection',
] as const;

const AUTH_RELATION_EXPORTS = [
  'userRelations',
  'sessionRelations',
  'accountRelations',
] as const;

const MIGRATION_TERMINAL_TAG = '0042_tool_call_sequence';

const TEXT_VERSIONING_TABLE_EXPORTS = ['textScope', 'storedText'] as const;

const TEXT_VERSIONING_TERMINAL_TABLES = [
  'public.stored_text',
  'public.text_scope',
] as const;

const MODEL_EXECUTION_TABLE_EXPORTS = [
  'modelCall',
  'modelImageJob',
  'modelImageJobDisposal',
] as const;

const MODEL_EXECUTION_TERMINAL_TABLES = [
  'public.model_call',
  'public.model_image_job',
  'public.model_image_job_disposal',
] as const;

const STORIES_TABLE_EXPORTS = [
  'story',
  'storyMember',
  'storyConfiguration',
  'storyConfigurationReference',
  'storyReceipt',
] as const;

const STORIES_TERMINAL_TABLES = [
  'public.story',
  'public.story_configuration',
  'public.story_configuration_reference',
  'public.story_member',
  'public.story_receipt',
] as const;

const STORY_PLAY_TABLE_EXPORTS = [
  'storyPassage',
  'storyChoice',
  'storySetting',
  'storyStep',
  'storyAttempt',
  'storyToolCall',
  'storyWorkspaceRevision',
  'storyDocumentClass',
  'storyInspectionAudit',
  'storyIllustration',
] as const;

const STORY_PLAY_TERMINAL_TABLES = [
  'public.story_attempt',
  'public.story_choice',
  'public.story_document_class',
  'public.story_illustration',
  'public.story_inspection_audit',
  'public.story_passage',
  'public.story_setting',
  'public.story_step',
  'public.story_tool_call',
  'public.story_workspace_revision',
] as const;

const MIGRATION_JOURNAL_DIGEST =
  'b699378677e4c3c924014914f1b90872a40b5a1bf6985eabb1f40ebbecb2e084';

const fixturePath = path.resolve('test/fixtures/schema-baseline.json');

function loadBaseline(): TerminalSnapshot {
  return parseSnapshot(readFileSync(fixturePath, 'utf8'));
}

interface TerminalSnapshot extends Record<string, unknown> {
  tables: Record<string, unknown>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function parseSnapshot(text: string): TerminalSnapshot {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !isRecord(parsed.tables)) {
    throw new Error('snapshot has no tables');
  }
  return { ...parsed, tables: parsed.tables };
}

/** The `idx` and `tag` of every journal entry. */
function parseJournal(text: string): { idx: number; tag: string }[] {
  const parsed: unknown = JSON.parse(text);
  const entries = isRecord(parsed) ? parsed.entries : undefined;
  if (!Array.isArray(entries)) {
    throw new Error('migration journal has no entries list');
  }
  return entries.map((entry: unknown) => {
    if (
      !isRecord(entry) ||
      typeof entry.idx !== 'number' ||
      typeof entry.tag !== 'string'
    ) {
      throw new Error('migration journal entry is malformed');
    }
    return { idx: entry.idx, tag: entry.tag };
  });
}

function loadTerminalSnapshot(): TerminalSnapshot {
  const meta = path.resolve('../../packages/foundation/db/migrations/meta');
  const journal = parseJournal(
    readFileSync(path.join(meta, '_journal.json'), 'utf8'),
  );
  const last = journal.at(-1);
  if (!last) {
    throw new Error('migration journal has no entries');
  }
  return parseSnapshot(
    readFileSync(
      path.join(meta, `${String(last.idx).padStart(4, '0')}_snapshot.json`),
      'utf8',
    ),
  );
}

function terminalNames(): string[] {
  return Object.keys(loadTerminalSnapshot().tables).sort();
}

function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) {
    throw new Error(`expected ${what} to be present`);
  }
  return value;
}

function collectTables(
  moduleNs: Record<string, unknown>,
): Map<string, PgTable> {
  const tables = new Map<string, PgTable>();
  for (const [name, value] of Object.entries(moduleNs)) {
    if (is(value, PgTable)) {
      tables.set(name, value);
    }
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
  assert.deepEqual(
    [...rootTables.keys()].sort(),
    [...exports.keys()].sort(),
    'root/partition export inventory mismatch',
  );
  for (const [name, table] of exports) {
    assert.equal(
      rootTables.get(name),
      table,
      `root export object identity mismatch: ${name}`,
    );
  }
  assert.deepEqual(
    [...names].sort(),
    [...expectedNames].sort(),
    'terminal/registry table inventory mismatch',
  );
}

const partitions = [
  auth,
  admin,
  usage,
  entitlements,
  billing,
  storyteller,
  collections,
  stories,
  storyPlay,
  textVersioning,
  modelExecution,
];

test('actual explicit registry and root exports match rolling terminal identity', () => {
  assertRegistry(partitions, registry, terminalNames());
});

test('duplicate, omitted, unexpected and shadowed table exports are refused', () => {
  const expected = terminalNames();
  assert.throws(() => {
    assertRegistry(
      [...partitions, { duplicateUser: auth.user }],
      registry,
      expected,
    );
  }, /duplicate qualified name/);
  const { user: omitted, ...withoutUser } = auth;
  assert.equal(omitted, auth.user);
  const { user: omittedRoot, ...withoutRootUser } = registry;
  assert.equal(omittedRoot, auth.user);
  assert.throws(() => {
    assertRegistry(
      [
        withoutUser,
        admin,
        usage,
        entitlements,
        billing,
        storyteller,
        collections,
        stories,
        storyPlay,
        textVersioning,
        modelExecution,
      ],
      registry,
      expected,
    );
  }, /root\/partition/);
  assert.throws(() => {
    assertRegistry(
      [
        withoutUser,
        admin,
        usage,
        entitlements,
        billing,
        storyteller,
        collections,
        stories,
        storyPlay,
        textVersioning,
        modelExecution,
      ],
      withoutRootUser,
      expected,
    );
  }, /terminal\/registry/);
  const extra = pgTable('dbf_guard_unexpected', {
    id: integer('id').primaryKey(),
  });
  assert.throws(() => {
    assertRegistry(
      [...partitions, { extra }],
      { ...registry, extra },
      expected,
    );
  }, /terminal\/registry/);
  assert.throws(() => {
    assertRegistry(partitions, { ...registry, user: extra }, expected);
  }, /root export object identity/);
});

test('auth registry partition exposes exactly the five Better Auth tables', () => {
  const partitionTables = collectTables(auth);
  assert.equal(partitionTables.size, AUTH_TABLE_EXPORTS.length);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...AUTH_TABLE_EXPORTS].sort(),
  );
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual([...qualified].sort(), [...AUTH_TERMINAL_TABLES].sort());
});

test('admin registry partition exposes exactly the access audit table by object identity', () => {
  const partitionTables = collectTables(admin);
  assert.deepEqual([...partitionTables.keys()], ['accessAudit']);
  assert.equal(admin.accessAudit, adminSource.accessAudit);
  assert.equal(registry.accessAudit, adminSource.accessAudit);
  const names = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual(names, ['admin.access_audit']);
});

test('usage registry partition exposes exactly the seven finance tables by object identity', () => {
  const partitionTables = collectTables(usage);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...USAGE_TABLE_EXPORTS].sort(),
  );
  for (const name of USAGE_TABLE_EXPORTS) {
    assert.equal(
      usage[name],
      usageSource[name],
      `${name} is not the @offscreen/usage/db object`,
    );
    assert.equal(
      registry[name],
      usageSource[name],
      `root ${name} is not the @offscreen/usage/db object`,
    );
  }
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual([...qualified].sort(), [...USAGE_TERMINAL_TABLES].sort());
});

test('billing registry partition exposes exactly its five tables by object identity', () => {
  const tables = [
    'billingCustomer',
    'billingEvent',
    'billingInvoice',
    'billingOperation',
    'billingSubscription',
  ] as const;
  assert.deepEqual([...collectTables(billing).keys()].sort(), [...tables]);
  for (const name of tables) {
    assert.equal(
      billing[name],
      billingSource[name],
      `${name} is not the @offscreen/billing/db object`,
    );
    assert.equal(
      registry[name],
      billingSource[name],
      `${name} is not on the root registry`,
    );
  }
  assert.equal(billing.billingSyncTicket, billingSource.billingSyncTicket);
});

test('entitlements registry partition exposes exactly the feature and change tables by object identity', () => {
  const partitionTables = collectTables(entitlements);
  assert.deepEqual([...partitionTables.keys()].sort(), [
    'entitlementChange',
    'entitlementFeature',
  ]);
  assert.equal(
    entitlements.entitlementFeature,
    entitlementsSource.entitlementFeature,
  );
  assert.equal(
    entitlements.entitlementChange,
    entitlementsSource.entitlementChange,
  );
  assert.equal(
    registry.entitlementFeature,
    entitlementsSource.entitlementFeature,
  );
  assert.equal(
    registry.entitlementChange,
    entitlementsSource.entitlementChange,
  );
});

test('storyteller registry partition exposes exactly the eight profile and skill tables by object identity', () => {
  const partitionTables = collectTables(storyteller);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...STORYTELLER_TABLE_EXPORTS].sort(),
  );
  for (const name of STORYTELLER_TABLE_EXPORTS) {
    assert.equal(
      storyteller[name],
      storytellerSource[name],
      `${name} is not the @offscreen/storyteller/db object`,
    );
    assert.equal(
      registry[name],
      storytellerSource[name],
      `root ${name} is not the @offscreen/storyteller/db object`,
    );
  }
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual(
    [...qualified].sort(),
    [...STORYTELLER_TERMINAL_TABLES].sort(),
  );
});

test('collections registry partition exposes exactly the eight collection tables by object identity', () => {
  const partitionTables = collectTables(collections);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...COLLECTIONS_TABLE_EXPORTS].sort(),
  );
  for (const name of COLLECTIONS_TABLE_EXPORTS) {
    assert.equal(
      collections[name],
      collectionsSource[name],
      `${name} is not the @offscreen/document-collections/db object`,
    );
    assert.equal(
      registry[name],
      collectionsSource[name],
      `root ${name} is not the @offscreen/document-collections/db object`,
    );
  }
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual(
    [...qualified].sort(),
    [...COLLECTIONS_TERMINAL_TABLES].sort(),
  );
});

test('stories registry partition exposes exactly the five story tables by object identity', () => {
  const partitionTables = collectTables(stories);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...STORIES_TABLE_EXPORTS].sort(),
  );
  for (const name of STORIES_TABLE_EXPORTS) {
    assert.equal(
      stories[name],
      storiesSource[name],
      `${name} is not the @offscreen/stories/db object`,
    );
    assert.equal(
      registry[name],
      storiesSource[name],
      `root ${name} is not the @offscreen/stories/db object`,
    );
  }
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual([...qualified].sort(), [...STORIES_TERMINAL_TABLES].sort());
});

test('story-play registry partition exposes exactly the ten story-play tables by object identity', () => {
  const partitionTables = collectTables(storyPlay);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...STORY_PLAY_TABLE_EXPORTS].sort(),
  );
  for (const name of STORY_PLAY_TABLE_EXPORTS) {
    assert.equal(
      storyPlay[name],
      storyPlaySource[name],
      `${name} is not the @offscreen/story-play/db object`,
    );
    assert.equal(
      registry[name],
      storyPlaySource[name],
      `root ${name} is not the @offscreen/story-play/db object`,
    );
  }
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual(
    [...qualified].sort(),
    [...STORY_PLAY_TERMINAL_TABLES].sort(),
  );
});

test('text-versioning registry partition exposes exactly the two store tables by object identity', () => {
  const partitionTables = collectTables(textVersioning);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...TEXT_VERSIONING_TABLE_EXPORTS].sort(),
  );
  for (const name of TEXT_VERSIONING_TABLE_EXPORTS) {
    assert.equal(
      textVersioning[name],
      textVersioningSource[name],
      `${name} is not the @offscreen/text-versioning/db object`,
    );
    assert.equal(
      registry[name],
      textVersioningSource[name],
      `root ${name} is not the @offscreen/text-versioning/db object`,
    );
  }
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual(
    [...qualified].sort(),
    [...TEXT_VERSIONING_TERMINAL_TABLES].sort(),
  );
});

test('model-execution registry partition exposes exactly its tables by object identity', () => {
  const partitionTables = collectTables(modelExecution);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...MODEL_EXECUTION_TABLE_EXPORTS].sort(),
  );
  for (const name of MODEL_EXECUTION_TABLE_EXPORTS) {
    assert.equal(modelExecution[name], modelExecutionSource[name]);
    assert.equal(registry[name], modelExecutionSource[name]);
  }
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual(
    [...qualified].sort(),
    [...MODEL_EXECUTION_TERMINAL_TABLES].sort(),
  );
});

test('migration journal on this branch is unchanged', () => {
  const journalPath = path.resolve(
    '../../packages/foundation/db/migrations/meta/_journal.json',
  );
  const journalText = readFileSync(journalPath, 'utf8');
  const digest = createHash('sha256').update(journalText).digest('hex');
  assert.equal(digest, MIGRATION_JOURNAL_DIGEST);
  const journal = parseJournal(journalText);
  assert.equal(journal.length, 43);
  assert.equal(journal.at(-1)?.tag, MIGRATION_TERMINAL_TAG);
});

test('frozen synthetic baseline digest matches terminal snapshot', () => {
  const baseline = loadBaseline();
  const terminal = loadTerminalSnapshot();
  assert.equal(
    canonicalSnapshotDigest(baseline),
    canonicalSnapshotDigest(terminal),
  );
});

test('auth relation exports are identical to @offscreen/authn/db', () => {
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
  const copy = structuredClone(loadBaseline());
  const firstKey = must(Object.keys(copy.tables).sort()[0], 'a table');
  const table = must(copy.tables[firstKey], firstKey);
  assert.ok(isRecord(table));
  table.name = 'mutated_table_name';
  const terminal = loadTerminalSnapshot();
  assert.notEqual(
    canonicalSnapshotDigest(copy),
    canonicalSnapshotDigest(terminal),
  );
});
