import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'vitest';
import { is, Relations } from 'drizzle-orm';
import { getTableConfig, PgTable, pgTable, integer } from 'drizzle-orm/pg-core';
import {
  accountRelations as registryAccountRelations,
  sessionRelations as registrySessionRelations,
  userRelations as registryUserRelations,
} from '../../src/index.ts';
import * as admin from '@offscreen/admin/db';
import * as agents from '@offscreen/agents/db';
import * as usage from '@offscreen/usage/db';
import * as billing from '@offscreen/billing/db';
import * as storyteller from '@offscreen/storyteller/db';
import * as collections from '@offscreen/document-collections/db';
import * as storyPlay from '@offscreen/story-play/db';
import * as stories from '@offscreen/stories/db';
import * as textVersioning from '@offscreen/text-versioning/db';
import * as modelExecution from '@offscreen/model-execution/db';
import * as imageJobs from '@offscreen/image-jobs/db';
import * as illustrations from '@offscreen/illustrations/db';
import * as auth from '@offscreen/authn/db';
import * as registry from '../../src/index.ts';
import {
  accountRelations as sourceAccountRelations,
  sessionRelations as sourceSessionRelations,
  userRelations as sourceUserRelations,
} from '@offscreen/authn/db';
import { canonicalSnapshotDigest } from '../../src/canonical-snapshot.rules.ts';

const AUTH_TABLE_EXPORTS = [
  'user',
  'session',
  'account',
  'verification',
  'accountClosure',
] as const;

const AUTH_TERMINAL_TABLES = [
  'public.account',
  'public.account_closure',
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
] as const;

const USAGE_TERMINAL_TABLES = [
  'public.usage_account',
  'public.usage_allocation',
  'public.usage_attempt',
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
] as const;

const STORYTELLER_TERMINAL_TABLES = [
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
  'collectionAdoption',
  'collectionDocumentVersion',
  'collectionGrant',
] as const;

const COLLECTIONS_TERMINAL_TABLES = [
  'public.collection_document',
  'public.collection_document_version',
  'public.collection_adoption',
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

const MIGRATION_TERMINAL_TAG = '0082_billing_membership_ending';

const TEXT_VERSIONING_TABLE_EXPORTS = ['textScope', 'storedText'] as const;

const TEXT_VERSIONING_TERMINAL_TABLES = [
  'public.stored_text',
  'public.text_scope',
] as const;

const MODEL_EXECUTION_TABLE_EXPORTS = ['modelCall'] as const;

const IMAGE_JOBS_TABLE_EXPORTS = [
  'modelImageJob',
  'modelImageJobDisposal',
] as const;

const MODEL_EXECUTION_TERMINAL_TABLES = ['public.model_call'] as const;

const IMAGE_JOBS_TERMINAL_TABLES = [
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

const AGENTS_TABLE_EXPORTS = [
  'agentTurn',
  'agentToolCall',
  'skillVersion',
  'skillBlob',
] as const;

const AGENTS_TERMINAL_TABLES = [
  'public.agent_tool_call',
  'public.agent_turn',
  'public.skill_blob',
  'public.skill_version',
] as const;

const ILLUSTRATIONS_TABLE_EXPORTS = [
  'storyIllustration',
  'storyIllustrationOffer',
] as const;

const ILLUSTRATIONS_TERMINAL_TABLES = [
  'public.story_illustration',
  'public.story_illustration_offer',
] as const;

const STORY_PLAY_TABLE_EXPORTS = [
  'storyPassage',
  'storyChoice',
  'storySetting',
  'storyStep',
  'storySetup',
  'storyAttempt',
  'storyWorkspaceRevision',
  'storyInspectionAudit',
] as const;

const STORY_PLAY_TERMINAL_TABLES = [
  'public.story_attempt',
  'public.story_choice',
  'public.story_inspection_audit',
  'public.story_passage',
  'public.story_setting',
  'public.story_setup',
  'public.story_step',
  'public.story_workspace_revision',
] as const;

const MIGRATION_JOURNAL_DIGEST =
  'b65cac7d6cb37706df8f060f14b7192dd3b4c44a8023566eac48263ec41412bf';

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
  const meta = path.resolve('migrations/meta');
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
  billing,
  storyteller,
  collections,
  stories,
  storyPlay,
  agents,
  textVersioning,
  modelExecution,
  imageJobs,
  illustrations,
];

test('MIG-1 actual explicit registry and root exports match rolling terminal identity', () => {
  assertRegistry(partitions, registry, terminalNames());
});

test('MIG-1 duplicate, omitted, unexpected and shadowed table exports are refused', () => {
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
        billing,
        storyteller,
        collections,
        stories,
        storyPlay,
        agents,
        textVersioning,
        modelExecution,
        imageJobs,
        illustrations,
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
        billing,
        storyteller,
        collections,
        stories,
        storyPlay,
        agents,
        textVersioning,
        modelExecution,
        imageJobs,
        illustrations,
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

test('MIG-1 auth tables in the registry are exactly the four Better Auth tables', () => {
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

test('MIG-1 admin tables in the registry are exactly the access audit table by object identity', () => {
  const partitionTables = collectTables(admin);
  assert.deepEqual([...partitionTables.keys()], ['accessAudit']);
  assert.equal(registry.accessAudit, admin.accessAudit);
  const names = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual(names, ['admin.access_audit']);
});

test('MIG-1 usage tables in the registry are exactly its finance tables by object identity', () => {
  const partitionTables = collectTables(usage);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...USAGE_TABLE_EXPORTS].sort(),
  );
  for (const name of USAGE_TABLE_EXPORTS) {
    assert.equal(
      registry[name],
      usage[name],
      `${name} is not the @offscreen/usage/db object`,
    );
  }
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual([...qualified].sort(), [...USAGE_TERMINAL_TABLES].sort());
});

test('MIG-1 billing tables in the registry are exactly its six tables by object identity', () => {
  const tables = [
    'billingCustomer',
    'billingEvent',
    'billingInvoice',
    'billingMembershipEnding',
    'billingOperation',
    'billingSubscription',
  ] as const;
  assert.deepEqual([...collectTables(billing).keys()].sort(), [...tables]);
  for (const name of tables) {
    assert.equal(
      registry[name],
      billing[name],
      `${name} is not on the root registry`,
    );
  }
});

test('MIG-1 storyteller tables in the registry are exactly the six profile tables by object identity', () => {
  const partitionTables = collectTables(storyteller);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...STORYTELLER_TABLE_EXPORTS].sort(),
  );
  for (const name of STORYTELLER_TABLE_EXPORTS) {
    assert.equal(
      registry[name],
      storyteller[name],
      `${name} is not the @offscreen/storyteller/db object`,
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

test('MIG-1 collections tables in the registry are exactly the collection tables by object identity', () => {
  const partitionTables = collectTables(collections);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...COLLECTIONS_TABLE_EXPORTS].sort(),
  );
  for (const name of COLLECTIONS_TABLE_EXPORTS) {
    assert.equal(
      registry[name],
      collections[name],
      `${name} is not the @offscreen/document-collections/db object`,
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

test('MIG-1 stories tables in the registry are exactly the five story tables by object identity', () => {
  const partitionTables = collectTables(stories);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...STORIES_TABLE_EXPORTS].sort(),
  );
  for (const name of STORIES_TABLE_EXPORTS) {
    assert.equal(
      registry[name],
      stories[name],
      `${name} is not the @offscreen/stories/db object`,
    );
  }
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual([...qualified].sort(), [...STORIES_TERMINAL_TABLES].sort());
});

test('MIG-1 story-play tables in the registry are exactly the eight story-play tables by object identity', () => {
  const partitionTables = collectTables(storyPlay);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...STORY_PLAY_TABLE_EXPORTS].sort(),
  );
  for (const name of STORY_PLAY_TABLE_EXPORTS) {
    assert.equal(
      registry[name],
      storyPlay[name],
      `${name} is not the @offscreen/story-play/db object`,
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

test('MIG-1 agents tables in the registry are exactly the turn, call and skill tables by object identity', () => {
  const partitionTables = collectTables(agents);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...AGENTS_TABLE_EXPORTS].sort(),
  );
  for (const name of AGENTS_TABLE_EXPORTS) {
    assert.equal(
      registry[name],
      agents[name],
      `${name} is not the @offscreen/agents/db object`,
    );
  }
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual([...qualified].sort(), [...AGENTS_TERMINAL_TABLES].sort());
});

test('MIG-1 text-versioning tables in the registry are exactly the two store tables by object identity', () => {
  const partitionTables = collectTables(textVersioning);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...TEXT_VERSIONING_TABLE_EXPORTS].sort(),
  );
  for (const name of TEXT_VERSIONING_TABLE_EXPORTS) {
    assert.equal(
      registry[name],
      textVersioning[name],
      `${name} is not the @offscreen/text-versioning/db object`,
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

test('MIG-1 model-execution tables in the registry are exactly its tables by object identity', () => {
  const partitionTables = collectTables(modelExecution);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...MODEL_EXECUTION_TABLE_EXPORTS].sort(),
  );
  for (const name of MODEL_EXECUTION_TABLE_EXPORTS) {
    assert.equal(registry[name], modelExecution[name]);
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

test('MIG-1 image-jobs tables in the registry are exactly its tables by object identity', () => {
  const partitionTables = collectTables(imageJobs);
  assert.deepEqual(
    [...partitionTables.keys()].sort(),
    [...IMAGE_JOBS_TABLE_EXPORTS].sort(),
  );
  for (const name of IMAGE_JOBS_TABLE_EXPORTS) {
    assert.equal(registry[name], imageJobs[name]);
  }
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual(
    [...qualified].sort(),
    [...IMAGE_JOBS_TERMINAL_TABLES].sort(),
  );
});

test('MIG-1 the illustrations table in the registry is the package’s own by object identity', () => {
  const partitionTables = collectTables(illustrations);
  assert.deepEqual(
    [...partitionTables.keys()],
    [...ILLUSTRATIONS_TABLE_EXPORTS],
  );
  assert.equal(registry.storyIllustration, illustrations.storyIllustration);
  assert.equal(
    registry.storyIllustrationOffer,
    illustrations.storyIllustrationOffer,
  );
  const qualified = [...partitionTables.values()].map((table) => {
    const cfg = getTableConfig(table);
    return `${cfg.schema ?? 'public'}.${cfg.name}`;
  });
  assert.deepEqual(qualified, [...ILLUSTRATIONS_TERMINAL_TABLES]);
});

test('MIG-25 the migration journal on this branch is unchanged', () => {
  const journalPath = path.resolve('migrations/meta/_journal.json');
  const journalText = readFileSync(journalPath, 'utf8');
  const digest = createHash('sha256').update(journalText).digest('hex');
  assert.equal(digest, MIGRATION_JOURNAL_DIGEST);
  const journal = parseJournal(journalText);
  assert.equal(journal.length, 83);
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

test('MIG-2 auth relation exports are identical to @offscreen/authn/db', () => {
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

test('MIG-8 mutating a copied snapshot table name breaks the baseline digest', () => {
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
