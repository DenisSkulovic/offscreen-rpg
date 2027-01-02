// Managed collections inside their consumer's transaction. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'vitest';
import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { EditResult } from '../../src/index.js';
import {
  alice,
  allow,
  committed,
  create,
  newManaged,
  NOT_AVAILABLE,
  prepared,
  refOf,
  services,
  useDatabase,
} from '../fixtures/collections.js';
import { must } from '../fixtures/must.js';

const store = useDatabase();
const manager = { scopeId: 'scope-1', actorId: 'service' };

function publish(
  edition: ReturnType<typeof prepared>,
  as: typeof manager = manager,
): Promise<EditResult> {
  return store.db.transaction((tx) =>
    services.managed.commitEdition(tx, as, edition),
  );
}

/** The consumer's transaction, which fails after `work`. */
async function rolledBack(work: (tx: Tx) => Promise<unknown>) {
  const failure = new Error('the consumer fails');
  await assert.rejects(
    store.db.transaction(async (tx) => {
      await work(tx);
      throw failure;
    }),
    failure,
  );
}

test('DC-32 a managed collection is gone with the consumer transaction that made it', async () => {
  const operationId = randomUUID();
  await rolledBack((tx) =>
    services.managed.createCollection(tx, manager, { operationId, title: 'M' }),
  );
  assert.equal(
    await store.count(
      sql`document_collection WHERE creation_operation_id = ${operationId}`,
    ),
    0,
  );
});

test('DC-34 a managed edition is gone with the consumer transaction that made it, and can be committed again', async () => {
  const id = await newManaged(store.db, manager);
  const edition = prepared(manager, id, 0, [create('m.md', 'a draft')]);
  await rolledBack(async (tx) =>
    committed(await services.managed.commitEdition(tx, manager, edition)),
  );
  assert.equal(
    await store.count(sql`collection_edition WHERE collection_id = ${id}`),
    1, // the genesis edition
  );
  assert.equal(
    await store.count(sql`collection_search_text WHERE collection_id = ${id}`),
    0,
  );
  assert.equal(committed(await publish(edition)).edition, 1);
});

test('DC-30 DC-34 a repeated managed publication returns its edition and makes no other', async () => {
  const id = await newManaged(store.db, manager);
  const edition = prepared(manager, id, 0, [create('m.md', 'a draft')]);
  const first = await publish(edition);
  assert.ok(first.kind === 'committed');
  assert.deepEqual(await publish(edition), { ...first, replayed: true });
});

test('DC-132 another scope cannot publish into a managed collection', async () => {
  const id = await newManaged(store.db, manager);
  const foreign = { ...manager, scopeId: 'scope-2' };
  assert.deepEqual(
    await publish(
      prepared(foreign, id, 0, [create('m.md', 'not theirs')]),
      foreign,
    ),
    NOT_AVAILABLE,
  );
});

test('DC-35 DC-47 a consumer reads its managed edition, and every ordinary operation on it is refused', async () => {
  const id = await newManaged(store.db, manager);
  await publish(prepared(manager, id, 0, [create('a.md', 'alpha')]));
  const ref = refOf(id, 1);
  const page = await store.db.transaction((tx) =>
    services.reading.listDocumentsAt(tx, { ref, authorize: allow }),
  );
  assert.ok(page.kind === 'ok');
  const { documentId } = must(page.documents[0]);
  const read = await store.db.transaction((tx) =>
    services.reading.readDocumentAt(tx, { ref, documentId, authorize: allow }),
  );
  assert.ok(read.kind === 'ok' && read.text === 'alpha');

  const { members, writing, collections, adoption } = services;
  const operationId = randomUUID();
  for (const refused of [
    await members.readCurrentEdition(store.db, alice, id),
    await members.listDocuments(store.db, alice, { ref }),
    await members.readDocument(store.db, alice, { ref, documentId }),
    await writing.applyBatch(store.db, alice, {
      collectionId: id,
      operationId,
      baseEdition: 1,
      changes: [create('b.md', 'x')],
    }),
    await collections.setRole(store.db, alice, {
      collectionId: id,
      operationId,
      userId: alice.userId,
      role: 'owner',
    }),
    await store.db.transaction((tx) =>
      adoption.requireAdoptableEdition(tx, alice, randomUUID(), ref),
    ),
  ]) {
    assert.deepEqual(refused, NOT_AVAILABLE);
  }
});

test('DC-18 DC-24 one edition may remove a document, use its path as a folder and hold another as it was', async () => {
  const id = await newManaged(store.db, manager);
  const first = committed(
    await publish(
      prepared(manager, id, 0, [
        create('harbour', 'a file'),
        create('quay.md', 'stone'),
      ]),
    ),
  );
  const file = first.at('harbour');
  const kept = first.at('quay.md');
  const second = committed(
    await publish(
      prepared(manager, id, 1, [
        create('harbour/tide.md', 'high'),
        {
          kind: 'update',
          documentId: kept.documentId,
          expectedVersionId: kept.versionId,
          path: 'quay.md',
          body: 'stone',
        },
        {
          kind: 'remove',
          documentId: file.documentId,
          expectedVersionId: file.versionId,
        },
      ]),
    ),
  );
  assert.deepEqual(
    second.changed.map((c) => c.path),
    ['harbour/tide.md'],
  );
  assert.deepEqual(second.removed, [file.documentId]);
});
