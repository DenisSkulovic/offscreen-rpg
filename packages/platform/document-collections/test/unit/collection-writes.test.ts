import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { lockedRoot, membership } from '../fixtures/statements.js';
import { canonicalDigest } from '../../src/operations/operation-digest.rules.js';
import { createDocumentCollectionServices } from '../../src/index.js';

const id = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const op = '4f3a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';
const alice = { userId: 'alice' };
const manager = { scopeId: 'story-1', actorId: 'play' };

const root = (over: object = {}) =>
  lockedRoot(id, [
    {
      id,
      mode: 'ordinary',
      retiredAt: null,
      managerScopeId: null,
      ...over,
    },
  ]);
const receipt = (rows: Record<string, unknown>[] = []): ExpectedStatement => ({
  statement: 'from "collection_operation"',
  values: [id, op],
  answer: rows,
});
const recorded: ExpectedStatement = {
  statement: 'insert into "collection_operation"',
  optional: true,
};
const owners = (n: number): ExpectedStatement => ({
  statement: 'select count(*) from "collection_grant"',
  optional: true,
  answer: [{ owners: n }],
});
/** The statements that change a row other than the receipt. */
const writes = (statements: readonly { text: string }[]) =>
  statements.filter(
    ({ text }) =>
      /^(insert|update|delete)/.test(text) &&
      !text.includes('collection_operation'),
  ).length;

const owned = [root(), membership(id, 'alice', 'owner'), receipt()] as const;
const command = { collectionId: id, operationId: op, userId: 'bob' };

test('DC-5 a role change writes what differs and keeps the last owner', async () => {
  const cases = [
    { current: undefined, role: 'reader', kind: 'grant-added', wrote: 1 },
    { current: 'reader', role: 'reader', kind: 'grant-unchanged', wrote: 0 },
    { current: 'reader', role: 'editor', kind: 'grant-role-changed', wrote: 1 },
    { current: 'owner', role: 'editor', kind: 'last-owner', wrote: 0 },
  ];
  for (const { current, role, kind, wrote } of cases) {
    const fake = scriptedDatabase([
      ...owned,
      membership(id, 'bob', current),
      owners(1),
      { statement: 'insert into "collection_grant"', optional: true },
      { statement: 'update "collection_grant"', optional: true },
      recorded,
    ]);
    const result = await createDocumentCollectionServices().collections.setRole(
      fake.db,
      alice,
      { ...command, role },
    );
    assert.equal(result.kind, kind);
    assert.equal(writes(fake.statements), wrote, kind);
  }
});

test('DC-5 a revocation removes a member, never the last owner', async () => {
  const cases = [
    { current: undefined, held: 2, kind: 'grant-unchanged', wrote: 0 },
    { current: 'owner', held: 1, kind: 'last-owner', wrote: 0 },
    { current: 'owner', held: 2, kind: 'grant-revoked', wrote: 1 },
  ];
  for (const { current, held, kind, wrote } of cases) {
    const fake = scriptedDatabase([
      ...owned,
      membership(id, 'bob', current),
      owners(held),
      { statement: 'delete from "collection_grant"', optional: true },
      recorded,
    ]);
    const result = await createDocumentCollectionServices().collections.revoke(
      fake.db,
      alice,
      command,
    );
    assert.equal(result.kind, kind);
    assert.equal(writes(fake.statements), wrote, kind);
  }
});

test('DC-9 DC-31 an owner write refuses a retired root, a non-owner and a non-member, and replays by receipt', async () => {
  const digest = canonicalDigest('revoke-grant', alice, {
    collectionId: id,
    userId: 'bob',
  });
  const stored = [{ digest, resultKind: 'grant-revoked', resultEdition: null }];
  const cases = [
    {
      script: [root({ retiredAt: 'then' }), ...owned.slice(1)],
      expected: { kind: 'retired' },
    },
    {
      script: [root(), membership(id, 'alice', 'editor'), receipt()],
      expected: { kind: 'forbidden' },
    },
    {
      script: [root(), membership(id, 'alice', undefined)],
      expected: { kind: 'not-available' },
    },
    {
      script: [root({ mode: 'managed' })],
      expected: { kind: 'not-available' },
    },
    {
      script: [root(), membership(id, 'alice', 'reader'), receipt(stored)],
      expected: { kind: 'grant-revoked', replayed: true },
    },
    {
      script: [
        root(),
        membership(id, 'alice', 'owner'),
        receipt([{ ...stored[0], digest: 'other' }]),
      ],
      expected: { kind: 'operation-conflict' },
    },
  ];
  for (const { script, expected } of cases) {
    const fake = scriptedDatabase(script);
    const result = await createDocumentCollectionServices().collections.revoke(
      fake.db,
      alice,
      command,
    );
    assert.deepEqual(result, expected);
    assert.equal(writes(fake.statements), 0);
  }
});

test('DC-8 retiring and restoring change the root only when its state differs', async () => {
  const cases = [
    { change: 'retire', retiredAt: null, kind: 'collection-retired' },
    { change: 'retire', retiredAt: 'then', kind: 'unchanged' },
    { change: 'restore', retiredAt: 'then', kind: 'collection-restored' },
    { change: 'restore', retiredAt: null, kind: 'unchanged' },
  ] as const;
  for (const { change, retiredAt, kind } of cases) {
    const fake = scriptedDatabase([
      root({ retiredAt }),
      membership(id, 'alice', 'owner'),
      receipt(),
      { statement: 'update "document_collection"', optional: true },
      recorded,
    ]);
    const result = await createDocumentCollectionServices().collections[change](
      fake.db,
      alice,
      { collectionId: id, operationId: op },
    );
    assert.deepEqual(result, { kind, replayed: false });
    assert.equal(writes(fake.statements), kind === 'unchanged' ? 0 : 1);
  }
  const invalid = await createDocumentCollectionServices().collections.retire(
    scriptedDatabase().db,
    alice,
    {},
  );
  assert.equal(invalid.kind, 'invalid-input');
});

const earlier = (digest: string): ExpectedStatement[] => [
  { statement: 'insert into "document_collection"', answer: [] },
  {
    statement: 'from "document_collection"',
    answer: [{ id, digest }],
  },
];

test('DC-2 a repeated creation returns its root without a second genesis, or conflicts', async () => {
  const input = { operationId: op, title: 'Lore' };
  const same = canonicalDigest('create-collection', alice, { title: 'Lore' });
  for (const [digest, expected] of [
    [same, { kind: 'created', collectionId: id, replayed: true }],
    ['other', { kind: 'operation-conflict' }],
  ] as const) {
    const fake = scriptedDatabase(earlier(digest));
    const result = await createDocumentCollectionServices().collections.create(
      fake.db,
      alice,
      input,
    );
    assert.deepEqual(result, expected);
    assert.equal(writes(fake.statements), 1);
  }
});

test('DC-32 a managed root is claimed with its genesis and no grant; bad input writes nothing', async () => {
  const { managed } = createDocumentCollectionServices();
  const fake = scriptedDatabase([
    {
      statement: 'insert into "document_collection"',
      answer: [{ id }],
    },
    { statement: 'insert into "collection_edition"' },
  ]);
  const created = await fake.db.transaction((tx) =>
    managed.createCollection(tx, manager, { operationId: op, title: 'Lore' }),
  );
  assert.equal(created.kind, 'created');
  assert.equal(writes(fake.statements), 2);

  const refused = scriptedDatabase();
  const invalid = await refused.db.transaction((tx) =>
    managed.createCollection(tx, { scopeId: '', actorId: 'play' }, {}),
  );
  assert.equal(invalid.kind, 'invalid-input');
  assert.equal(writes(refused.statements), 0);
});

test('DC-98 only the manager scope reads a managed collection', async () => {
  const { managed } = createDocumentCollectionServices();
  const head = { edition: 2, title: 'Lore', createdAt: 'then' };
  for (const [row, editions, expected] of [
    [{ mode: 'managed', managerScopeId: 'story-1' }, [head], 'ok'],
    [{ mode: 'managed', managerScopeId: 'story-1' }, [], 'not-available'],
    [{ mode: 'managed', managerScopeId: 'story-2' }, [head], 'not-available'],
    [{ mode: 'ordinary', managerScopeId: null }, [head], 'not-available'],
  ] as const) {
    const fake = scriptedDatabase([
      { statement: 'from "document_collection"', answer: [row] },
      {
        statement: 'from "collection_edition"',
        answer: [...editions],
        optional: true,
      },
    ]);
    const result = await fake.db.transaction((tx) =>
      managed.getEdition(tx, manager, id),
    );
    assert.equal(result.kind, expected);
  }
});

test('DC-33 a prepared edition is committed only by the manager that prepared it', async () => {
  const { managed } = createDocumentCollectionServices();
  const fake = scriptedDatabase();
  const result = await fake.db.transaction((tx) =>
    managed.commitEdition(tx, manager, {
      scopeId: 'story-2',
      actorId: 'play',
      baseEdition: 0,
      digest: 'd',
      batch: {
        collectionId: id,
        operationId: op,
        changes: [],
        digestInput: {},
      },
    }),
  );
  assert.equal(result.kind, 'operation-conflict');
  assert.equal(writes(fake.statements), 0);
});
