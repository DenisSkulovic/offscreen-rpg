import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Tx } from '@offscreen/db';
import {
  scriptedDatabase,
  type ExpectedStatement,
  type ScriptedDatabase,
} from '@offscreen/db/testing';
import { createTextStore } from '@offscreen/text-versioning/store';
import { lockedRoot, storingTexts } from '../../../test/fixtures/statements.js';
import { CollectionRepository } from '../../collections/collection.repository.js';
import { CollectionService } from '../../collections/collection.service.js';
import { CollectionLockRepository } from '../../operations/collection-lock.repository.js';
import { canonicalDigest } from '../../operations/operation-digest.rules.js';
import { OperationReceiptRepository } from '../../operations/operation-receipt.repository.js';
import { DocumentTextService } from '../../texts/document-text.service.js';
import { SearchTextRepository } from '../../texts/search-text.repository.js';
import { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import { EditionWriteRepository } from '../editions/edition-write.repository.js';
import { EditionWritingService } from '../editions/edition-writing.service.js';
import { ManagedCollectionService } from './managed-collection.service.js';
import { prepareManagedEdition } from './managed-preparation.rules.js';
import { ManagedCollectionRepository } from './managed.repository.js';

const locks = new CollectionLockRepository();
const receipts = new OperationReceiptRepository();
const managed = new ManagedCollectionService(
  new CollectionService(new CollectionRepository(), locks, receipts),
  new ManagedCollectionRepository(),
  new EditionWritingService(
    locks,
    receipts,
    new EditionWriteRepository(),
    new DocumentTextService(
      new SearchTextRepository(),
      new DocumentVersionRepository(),
      createTextStore(),
    ),
  ),
);

const id = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const op = '4f3a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';
const manager = { scopeId: 'story-1', actorId: 'play' };

const inTransaction = <T>(
  fake: ScriptedDatabase,
  run: (tx: Tx) => Promise<T>,
) => fake.db.transaction(run);
const writes = (fake: ScriptedDatabase) =>
  fake.queries().filter(({ text }) => /^\s*(insert|update|delete)/i.test(text))
    .length;

test('DC-32 a managed root is claimed with its scope and genesis and no grant', async () => {
  const digest = canonicalDigest(
    'create-collection',
    { userId: 'play' },
    { scopeId: 'story-1', title: 'Lore' },
  );
  const fake = scriptedDatabase([
    {
      statement: 'insert into "document_collection"',
      values: ['play', op, digest, 'managed', 'story-1'],
      answer: [{ id }],
    },
    { statement: 'insert into "collection_edition"', values: [0, 'Lore'] },
  ]);
  const created = await inTransaction(fake, (tx) =>
    managed.createCollection(tx, manager, { operationId: op, title: 'Lore' }),
  );
  assert.equal(created.kind, 'created');
  assert.equal(writes(fake), 2);
});

test('DC-32 a repeated managed creation returns the same collection and writes no genesis', async () => {
  const digest = canonicalDigest(
    'create-collection',
    { userId: 'play' },
    { scopeId: 'story-1', title: 'Lore' },
  );
  const fake = scriptedDatabase([
    { statement: 'insert into "document_collection"', answer: [] },
    { statement: 'from "document_collection"', answer: [{ id, digest }] },
  ]);
  assert.deepEqual(
    await inTransaction(fake, (tx) =>
      managed.createCollection(tx, manager, { operationId: op, title: 'Lore' }),
    ),
    { kind: 'created', collectionId: id, replayed: true },
  );
});

test('DC-32 a bad manager or creation input is invalid-input naming both, and writes nothing', async () => {
  const fake = scriptedDatabase();
  const invalid = await inTransaction(fake, (tx) =>
    managed.createCollection(tx, { scopeId: '', actorId: 'play' }, {}),
  );
  assert.ok(invalid.kind === 'invalid-input');
  assert.match(
    invalid.issues.join('|'),
    /^manager\.scopeId: .*\|operationId: .*\|title: /,
  );
  assert.deepEqual(fake.queries(), []);
  for (const [who, input] of [
    [
      { scopeId: '', actorId: 'play' },
      { operationId: op, title: 'T' },
    ],
    [manager, { operationId: op, title: '' }],
  ] as const) {
    const one = scriptedDatabase();
    const refused = await inTransaction(one, (tx) =>
      managed.createCollection(tx, who, input),
    );
    assert.equal(refused.kind, 'invalid-input');
    assert.deepEqual(one.queries(), []);
  }
});

test('DC-98 only the manager scope reads a managed collection, and a refused scope reads no edition', async () => {
  const head = { edition: 2, title: 'Lore', createdAt: 'then' };
  const editionRead = (rows: Record<string, unknown>[]): ExpectedStatement => ({
    statement: /from "collection_edition" .*order by .*"edition" desc limit/,
    values: [id, 1],
    answer: rows,
  });
  const read = (rows: Record<string, unknown>[], more: ExpectedStatement[]) =>
    inTransaction(
      scriptedDatabase([
        {
          statement: 'from "document_collection"',
          values: [id],
          answer: rows,
        },
        ...more,
      ]),
      (tx) => managed.getEdition(tx, manager, id),
    );
  const own = { mode: 'managed', managerScopeId: 'story-1' };
  assert.deepEqual(await read([own], [editionRead([head])]), {
    kind: 'ok',
    ...head,
  });
  assert.deepEqual(await read([own], [editionRead([])]), {
    kind: 'not-available',
  });
  for (const row of [
    [{ mode: 'managed', managerScopeId: 'story-2' }],
    [{ mode: 'ordinary', managerScopeId: null }],
    [{ mode: 'ordinary', managerScopeId: 'story-1' }],
    [],
  ]) {
    assert.deepEqual(await read(row, []), { kind: 'not-available' });
  }
});

function prepared() {
  const result = prepareManagedEdition(manager, {
    collectionId: id,
    operationId: op,
    baseEdition: 4,
    changes: [],
  });
  assert.ok(result.kind === 'ok');
  return result.prepared;
}

test('DC-33 a prepared edition is committed only by the manager that prepared it', async () => {
  for (const other of [
    { scopeId: 'story-2', actorId: 'play' },
    { scopeId: 'story-1', actorId: 'other' },
  ]) {
    const fake = scriptedDatabase();
    assert.deepEqual(
      await inTransaction(fake, (tx) =>
        managed.commitEdition(tx, other, prepared()),
      ),
      { kind: 'operation-conflict' },
    );
    assert.deepEqual(fake.queries(), []);
  }
});

const managedRoot = (managerScopeId: string) =>
  lockedRoot(id, [{ id, mode: 'managed', retiredAt: null, managerScopeId }]);
const noReceipt: ExpectedStatement = {
  statement: 'from "collection_operation"',
  values: [id, op],
};

test('DC-34 an empty checkpoint commits the next edition under the publish action, reading no grant', async () => {
  const candidate = prepared();
  const fake = scriptedDatabase([
    managedRoot('story-1'),
    noReceipt,
    { statement: 'select max("edition")', answer: [{ edition: 4 }] },
    { statement: 'from "collection_document_version" inner join' },
    {
      statement: 'select "title" from "collection_edition"',
      answer: [{ title: 'Lore' }],
    },
    ...storingTexts(id),
    {
      statement: 'insert into "collection_operation"',
      values: [
        'play',
        'publish-managed-edition',
        candidate.digest,
        'edition-created',
        5,
      ],
    },
    { statement: 'insert into "collection_edition"', values: [5, 'Lore', op] },
    { statement: /"from_edition" = /, values: [id, 5] },
    { statement: /"to_edition" = /, values: [id, 5] },
  ]);
  assert.deepEqual(
    await inTransaction(fake, (tx) =>
      managed.commitEdition(tx, manager, candidate),
    ),
    {
      kind: 'committed',
      edition: 5,
      replayed: false,
      changed: [],
      removed: [],
    },
  );
});

test('DC-34 a stale base conflicts and another scope root is not-available; neither writes', async () => {
  const stale = scriptedDatabase([
    managedRoot('story-1'),
    noReceipt,
    { statement: 'select max("edition")', answer: [{ edition: 5 }] },
  ]);
  assert.deepEqual(
    await inTransaction(stale, (tx) =>
      managed.commitEdition(tx, manager, prepared()),
    ),
    { kind: 'conflict', reason: 'base-edition' },
  );
  const foreign = scriptedDatabase([managedRoot('story-9')]);
  assert.deepEqual(
    await inTransaction(foreign, (tx) =>
      managed.commitEdition(tx, manager, prepared()),
    ),
    { kind: 'not-available' },
  );
});

test('DC-83 a managed creation input that is not an object names the input as a whole', async () => {
  const invalid = await inTransaction(scriptedDatabase(), (tx) =>
    managed.createCollection(tx, manager, 'not a creation'),
  );
  assert.ok(invalid.kind === 'invalid-input');
  assert.match(invalid.issues[0] ?? '', /^\(input\): /);
});

// (not built)
test.todo(
  'DC-36 a fork reads exactly as its source up to the fork edition, with the same identities and edition numbers',
);
test.todo(
  'DC-37 after a fork, a new edition of either collection never appears in the other',
);
test.todo(
  'DC-38 a fork commits with the consumer transaction or not at all, refuses a missing source edition and replays',
);
