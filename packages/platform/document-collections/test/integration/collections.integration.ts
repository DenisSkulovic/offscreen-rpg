// Specification tests of REQUIREMENTS.md (DC-n titles) for collections, membership, edits, managed
// publication, adoption and exact reads, plus implementation tests of chunk storage (no ID).
// Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import { sql } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import {
  prepareManagedEdition,
  type EditResult,
  createDocumentCollectionServices,
} from '../../src/index.js';

import { must } from '../fixtures/must.js';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { inLine } from '../fixtures/in-line.js';
import { sqlErrorCode } from '../fixtures/sql-error.js';
import { chunkBounds } from '../../src/texts/body.rules.js';

const { adoption } = createDocumentCollectionServices();

const snapshot = createDocumentCollectionServices();

let fx: TestDatabase;
let db: Db;
beforeAll(async () => {
  fx = await createTestDatabase();
  db = fx.db;
});
afterAll(async () => {
  await fx.close();
});

const alice = { userId: 'alice' };
const bob = { userId: 'bob' };
const mallory = { userId: 'mallory' };
const op = () => randomUUID();
const NOT_AVAILABLE_RESULT = { kind: 'not-available' };

async function newCollection(actor = alice, title = 'Story') {
  const result = await createDocumentCollectionServices().collections.create(
    db,
    actor,
    {
      operationId: op(),
      title,
    },
  );
  assert.equal(result.kind, 'created');
  return result.collectionId;
}

const create = (path: string, body: string) => ({
  kind: 'create',
  path,
  title: path,
  mediaType: 'text/markdown',
  body,
});

async function batch(
  collectionId: string,
  changes: unknown[],
  extra: { baseEdition?: number; actor?: { userId: string } } = {},
) {
  const { actor, ...rest } = extra;
  // The base is the head as the owner sees it, unless the case names one.
  const head =
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      alice,
      collectionId,
    );
  return createDocumentCollectionServices().writing.applyBatch(
    db,
    actor ?? alice,
    {
      collectionId,
      operationId: op(),
      baseEdition: head.kind === 'ok' ? head.edition : 0,
      changes,
      ...rest,
    },
  );
}

function committed(result: EditResult) {
  assert.equal(result.kind, 'committed', JSON.stringify(result));
  return result;
}

async function sqlCode(
  statement: () => Promise<unknown>,
): Promise<string | undefined> {
  try {
    await statement();
  } catch (error) {
    return sqlErrorCode(error);
  }
  return undefined;
}

const count = async (query: ReturnType<typeof sql>) =>
  Number((await db.execute<{ n: string }>(query)).rows[0]?.n);

/** The collection's memberships as [user, role] pairs, read back from the table. */
const members = async (collectionId: string) =>
  (
    await db.execute<{ user_id: string; role: string }>(
      sql`select user_id, role from collection_grant where collection_id = ${collectionId} order by user_id`,
    )
  ).rows.map((row) => [row.user_id, row.role]);

test('DC-1 DC-30 creation makes a private collection at genesis edition 0 with the actor as only Owner; a repeat replays, a different title conflicts', async () => {
  const operationId = op();
  const title = '😀'.repeat(200); // the longest one, in characters (DC-86)
  const first = await createDocumentCollectionServices().collections.create(
    db,
    alice,
    {
      operationId,
      title,
    },
  );
  const again = await createDocumentCollectionServices().collections.create(
    db,
    alice,
    {
      operationId,
      title,
    },
  );
  assert.ok(first.kind === 'created' && again.kind === 'created');
  assert.equal(again.collectionId, first.collectionId);
  assert.equal(again.replayed, true);
  assert.deepEqual(
    await createDocumentCollectionServices().collections.create(db, alice, {
      operationId,
      title: 'Two',
    }),
    {
      kind: 'operation-conflict',
    },
  );
  const head =
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      alice,
      first.collectionId,
    );
  assert.ok(head.kind === 'ok');
  assert.deepEqual([head.edition, head.title], [0, title]);
  assert.deepEqual(await members(first.collectionId), [['alice', 'owner']]);
  assert.deepEqual(
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      mallory,
      first.collectionId,
    ),
    NOT_AVAILABLE_RESULT,
  );
  // Concurrent identical creations settle on one root.
  const shared = op();
  const raced = await Promise.all(
    [1, 2, 3].map(() =>
      createDocumentCollectionServices().collections.create(db, bob, {
        operationId: shared,
        title: 'Race',
      }),
    ),
  );
  assert.equal(
    new Set(raced.map((r) => (r.kind === 'created' ? r.collectionId : r.kind)))
      .size,
    1,
  );
});

test('DC-7 DC-75 demoting or revoking the last Owner returns last-owner and changes nothing, also when two Owners demote each other at once', async () => {
  const id = await newCollection();
  const self = await createDocumentCollectionServices().collections.revoke(
    db,
    alice,
    {
      collectionId: id,
      operationId: op(),
      userId: 'alice',
    },
  );
  assert.deepEqual(self, { kind: 'last-owner' });
  assert.deepEqual(
    await createDocumentCollectionServices().collections.setRole(db, alice, {
      collectionId: id,
      operationId: op(),
      userId: 'alice',
      role: 'reader',
    }),
    { kind: 'last-owner' },
  );
  assert.deepEqual(
    await members(id),
    [['alice', 'owner']],
    'refusals change nothing',
  );
  const added = await createDocumentCollectionServices().collections.setRole(
    db,
    alice,
    {
      collectionId: id,
      operationId: op(),
      userId: 'bob',
      role: 'owner',
    },
  );
  assert.equal(added.kind, 'grant-added');

  // Each demotion alone is legal; together they would leave no owner.
  const demote = (actor: { userId: string }, userId: string) => () =>
    createDocumentCollectionServices().collections.setRole(db, actor, {
      collectionId: id,
      operationId: op(),
      userId,
      role: 'reader',
    });
  const [first, second] = await inLine(
    fx,
    id,
    demote(alice, 'bob'),
    demote(bob, 'alice'),
  );
  assert.equal(first.kind, 'grant-role-changed');
  assert.deepEqual(second, { kind: 'forbidden' });
  assert.deepEqual(await members(id), [
    ['alice', 'owner'],
    ['bob', 'reader'],
  ]);
});

test('DC-18 DC-20 DC-25 DC-26 DC-69 swaps, path conflicts, remove and restore keep one live version per document and path', async () => {
  const id = await newCollection();
  const one = committed(
    await batch(id, [create('a.md', 'one'), create('b.md', 'two')]),
  );
  const byPath = (path: string) =>
    must(one.changed.find((c) => c.path === path));
  const a = byPath('a.md');
  const b = byPath('b.md');
  // Rename swap in one edition.
  const swapped = committed(
    await batch(
      id,
      [
        {
          kind: 'rename',
          documentId: a.documentId,
          expectedVersionId: a.versionId,
          path: 'b.md',
        },
        {
          kind: 'rename',
          documentId: b.documentId,
          expectedVersionId: b.versionId,
          path: 'a.md',
        },
      ],
      { baseEdition: 1 },
    ),
  );
  assert.equal(swapped.edition, 2);
  // File under file and duplicate paths are refused; nothing is written.
  const clash = await batch(id, [create('a.md/x.md', 'y')], { baseEdition: 2 });
  assert.equal(clash.kind, 'path-conflict');
  const dup = await batch(id, [create('a.md', 'y')], { baseEdition: 2 });
  assert.equal(dup.kind, 'path-conflict');
  const current =
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      alice,
      id,
    );
  assert.equal(current.kind === 'ok' && current.edition, 2);

  // Remove then restore keeps the identity under a fresh version.
  const history =
    await createDocumentCollectionServices().members.listDocumentHistory(
      db,
      alice,
      {
        collectionId: id,
        documentId: a.documentId,
      },
    );
  assert.ok(history.kind === 'ok');
  const open = must(history.versions.find((v) => v.toEdition === null));
  const removed = committed(
    await batch(
      id,
      [
        {
          kind: 'remove',
          documentId: a.documentId,
          expectedVersionId: open.versionId,
        },
      ],
      { baseEdition: 2 },
    ),
  );
  assert.deepEqual(removed.removed, [a.documentId]);
  // Remove ends the current version only: the earlier edition still holds the text.
  const readA = (edition: number) =>
    createDocumentCollectionServices().members.readDocument(db, alice, {
      ref: { collectionId: id, edition },
      documentId: a.documentId,
    });
  const earlier = await readA(2);
  assert.ok(earlier.kind === 'ok' && earlier.text === 'one');
  assert.deepEqual(await readA(removed.edition), NOT_AVAILABLE_RESULT);
  const restored = committed(
    await batch(
      id,
      [{ kind: 'restore', documentId: a.documentId, path: 'restored.md' }],
      { baseEdition: 3 },
    ),
  );
  assert.equal(restored.changed[0]?.documentId, a.documentId);
  assert.notEqual(restored.changed[0].versionId, open.versionId);

  // Structural invariants by SQL: one open interval per document and per path, no overlap, no gap-free reuse.
  assert.equal(
    await count(
      sql`select count(*) n from (select document_id from collection_document_version where collection_id = ${id} and to_edition is null group by document_id having count(*) > 1) x`,
    ),
    0,
  );
  assert.equal(
    await count(
      sql`select count(*) n from collection_document_version v join collection_document_version w on v.collection_id = w.collection_id and v.document_id = w.document_id and v.from_edition < w.from_edition and (v.to_edition is null or v.to_edition > w.from_edition) where v.collection_id = ${id}`,
    ),
    0,
  );
  // A live document cannot be restored.
  assert.deepEqual(
    await batch(id, [{ kind: 'restore', documentId: b.documentId }], {
      baseEdition: 4,
    }),
    { kind: 'conflict', reason: 'not-removed', documentId: b.documentId },
  );
  const bNow = must(swapped.changed.find((c) => c.documentId === b.documentId));
  committed(
    await batch(
      id,
      [
        {
          kind: 'remove',
          documentId: b.documentId,
          expectedVersionId: bNow.versionId,
        },
      ],
      { baseEdition: 4 },
    ),
  );
  // An unknown version conflicts; an occupied destination is a path conflict, never overwritten.
  assert.deepEqual(
    await batch(
      id,
      [
        {
          kind: 'restore',
          documentId: b.documentId,
          fromVersionId: randomUUID(),
        },
      ],
      { baseEdition: 5 },
    ),
    { kind: 'conflict', reason: 'version', documentId: b.documentId },
  );
  const occupied = await batch(
    id,
    [{ kind: 'restore', documentId: b.documentId, path: 'restored.md' }],
    { baseEdition: 5 },
  );
  assert.equal(occupied.kind, 'path-conflict');
  const head =
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      alice,
      id,
    );
  assert.ok(
    head.kind === 'ok' && head.edition === 5,
    'refusals commit nothing',
  );
});

test('DC-21 DC-23 DC-75 concurrent edits of one version: exactly one wins; an edit of another document commits', async () => {
  const id = await newCollection();
  const made = committed(
    await batch(id, [create('x.md', 'x0'), create('y.md', 'y0')]),
  );
  const x = must(made.changed.find((c) => c.path === 'x.md'));
  const y = must(made.changed.find((c) => c.path === 'y.md'));
  const edit = (body: string) => () =>
    createDocumentCollectionServices().writing.editDocument(db, alice, {
      collectionId: id,
      operationId: op(),
      documentId: x.documentId,
      expectedVersionId: x.versionId,
      body,
    });
  const [first, second] = await inLine(fx, id, edit('x1'), edit('x2'));
  committed(first);
  assert.equal(second.kind, 'conflict');
  const other = await createDocumentCollectionServices().writing.editDocument(
    db,
    alice,
    {
      collectionId: id,
      operationId: op(),
      documentId: y.documentId,
      expectedVersionId: y.versionId,
      body: 'y1',
    },
  );
  assert.equal(other.kind, 'committed');
  const editions = await count(
    sql`select count(*) n from collection_edition where collection_id = ${id}`,
  );
  assert.equal(editions, 4); // genesis, create, one winning x edit, y edit
});

test('DC-30 DC-80 a repeated operation returns the stored edition and a different input under the same id conflicts', async () => {
  const id = await newCollection();
  const operationId = op();
  const input = {
    collectionId: id,
    operationId,
    baseEdition: 0,
    changes: [create('r.md', 'replay')],
  };
  const first = committed(
    await createDocumentCollectionServices().writing.applyBatch(
      db,
      alice,
      input,
    ),
  );
  const again = committed(
    await createDocumentCollectionServices().writing.applyBatch(
      db,
      alice,
      input,
    ),
  );
  assert.equal(again.replayed, true);
  assert.equal(again.edition, first.edition);
  assert.equal(again.changed[0]?.versionId, first.changed[0]?.versionId);
  assert.deepEqual(
    await createDocumentCollectionServices().writing.applyBatch(db, alice, {
      ...input,
      changes: [create('r.md', 'different')],
    }),
    { kind: 'operation-conflict' },
  );
  assert.equal(
    await count(
      sql`select count(*) n from collection_edition where collection_id = ${id}`,
    ),
    2,
  );
});

test('DC-30 DC-32 DC-34 DC-35 managed creation and publication: scope, exact base, rollback with the consumer, replay, ordinary refusal', async () => {
  const manager = { scopeId: 'story-1', actorId: 'play' };
  const createInput = { operationId: op(), title: 'Managed' };
  const created = await db.transaction((tx) =>
    createDocumentCollectionServices().managed.createCollection(
      tx,
      manager,
      createInput,
    ),
  );
  assert.ok(created.kind === 'created');
  const id = created.collectionId;
  assert.deepEqual(
    await db.transaction((tx) =>
      createDocumentCollectionServices().managed.createCollection(
        tx,
        manager,
        createInput,
      ),
    ),
    { kind: 'created', collectionId: id, replayed: true },
  );
  // Every ordinary operation refuses a managed collection.
  assert.deepEqual(
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      alice,
      id,
    ),
    {
      kind: 'not-available',
    },
  );
  assert.deepEqual(await batch(id, [create('a.md', 'x')]), {
    kind: 'not-available',
  });
  assert.deepEqual(
    await createDocumentCollectionServices().collections.setRole(db, alice, {
      collectionId: id,
      operationId: op(),
      userId: 'alice',
      role: 'owner',
    }),
    NOT_AVAILABLE_RESULT,
  );
  assert.deepEqual(
    await db.transaction((tx) =>
      adoption.requireAdoptableEdition(tx, alice, {
        collectionId: id,
        edition: 0,
      }),
    ),
    NOT_AVAILABLE_RESULT,
  );
  assert.equal(
    await count(
      sql`select count(*) n from collection_grant where collection_id = ${id}`,
    ),
    0,
  );

  const body = `rollback-marker-${randomUUID()} `.repeat(400);
  const prepared = prepareManagedEdition(manager, {
    collectionId: id,
    operationId: op(),
    baseEdition: 0,
    changes: [create('m.md', body)],
  });
  assert.ok(prepared.kind === 'ok');
  const sentinel = new Error('rollback');
  await assert.rejects(
    db.transaction(async (tx) => {
      const result =
        await createDocumentCollectionServices().managed.commitEdition(
          tx,
          manager,
          prepared.prepared,
        );
      assert.equal(result.kind, 'committed');
      throw sentinel;
    }),
    sentinel,
  );
  assert.equal(
    await count(
      sql`select count(*) n from collection_edition where collection_id = ${id}`,
    ),
    1,
  );
  assert.equal(
    await count(
      sql`select count(*) n from collection_search_text where text like ${'rollback-marker-%'}`,
    ),
    0,
  );
  assert.equal(
    await count(
      sql`select count(*) n from collection_search_chunk c join collection_search_text t on t.collection_id = c.collection_id and t.text_id = c.text_id where t.text like ${'rollback-marker-%'}`,
    ),
    0,
  );

  // Committing for real, then a stale base and a foreign scope are refused.
  const ok = await db.transaction((tx) =>
    createDocumentCollectionServices().managed.commitEdition(
      tx,
      manager,
      prepared.prepared,
    ),
  );
  assert.equal(committed(ok).edition, 1);
  assert.deepEqual(
    await db.transaction((tx) =>
      createDocumentCollectionServices().managed.commitEdition(
        tx,
        manager,
        prepared.prepared,
      ),
    ),
    { ...committed(ok), replayed: true },
  );
  const stale = prepareManagedEdition(manager, {
    collectionId: id,
    operationId: op(),
    baseEdition: 0,
    changes: [],
  });
  assert.ok(stale.kind === 'ok');
  assert.deepEqual(
    await db.transaction((tx) =>
      createDocumentCollectionServices().managed.commitEdition(
        tx,
        manager,
        stale.prepared,
      ),
    ),
    { kind: 'conflict', reason: 'base-edition' },
  );
  const foreign = { scopeId: 'story-2', actorId: 'play' };
  const other = prepareManagedEdition(foreign, {
    collectionId: id,
    operationId: op(),
    baseEdition: 1,
    changes: [],
  });
  assert.ok(other.kind === 'ok');
  assert.deepEqual(
    await db.transaction((tx) =>
      createDocumentCollectionServices().managed.commitEdition(
        tx,
        foreign,
        other.prepared,
      ),
    ),
    { kind: 'not-available' },
  );
  // An intentional empty checkpoint advances the edition.
  const empty = prepareManagedEdition(manager, {
    collectionId: id,
    operationId: op(),
    baseEdition: 1,
    changes: [],
  });
  assert.ok(empty.kind === 'ok');
  assert.equal(
    committed(
      await db.transaction((tx) =>
        createDocumentCollectionServices().managed.commitEdition(
          tx,
          manager,
          empty.prepared,
        ),
      ),
    ).edition,
    2,
  );
});

test('DC-101 adopting the current edition pins the edition current under the root lock, with its title', async () => {
  const id = await newCollection();
  committed(await batch(id, [create('a.md', 'a')]));
  const head =
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      alice,
      id,
    );
  assert.ok(head.kind === 'ok');
  const current = head.edition;
  assert.ok(current > 0);
  assert.deepEqual(
    await db.transaction((tx) => adoption.adoptCurrentEdition(tx, alice, id)),
    {
      kind: 'ok',
      pin: { collectionId: id, edition: current },
      title: 'Story',
    },
  );
  assert.deepEqual(
    await db.transaction((tx) => adoption.adoptCurrentEdition(tx, mallory, id)),
    { kind: 'not-available' },
  );
});

test('DC-101 a publication racing the adoption is the edition adopted, or follows the commit of the adoption', async () => {
  const id = await newCollection();
  const publish = (path: string, baseEdition: number) => () =>
    createDocumentCollectionServices().writing.applyBatch(db, alice, {
      collectionId: id,
      operationId: op(),
      baseEdition,
      changes: [create(path, path)],
    });
  const adopt = () =>
    db.transaction((tx) => adoption.adoptCurrentEdition(tx, alice, id));
  const adopted = (edition: number) => ({
    kind: 'ok',
    pin: { collectionId: id, edition },
    title: 'Story',
  });

  const [ahead, after] = await inLine(fx, id, publish('a.md', 0), adopt);
  assert.equal(committed(ahead).edition, 1);
  assert.deepEqual(after, adopted(1));

  const [before, behind] = await inLine(fx, id, adopt, publish('b.md', 1));
  assert.deepEqual(before, adopted(1));
  assert.equal(committed(behind).edition, 2);
});

test('DC-68 the application runtime cannot rewrite or delete committed rows; only a version end may be set', async () => {
  const id = await newCollection();
  const made = must(
    committed(await batch(id, [create('i.md', 'immutable')])).changed[0],
  );
  const denied = [
    sql`update stored_text set digest = 'x'`,
    sql`delete from stored_text`,
    sql`update collection_indexed_edition set mode = 'on-demand'`,
    sql`delete from collection_indexed_edition`,
    sql`update collection_search_text set text = 'x'`,
    sql`update collection_search_chunk set start_cp = 1`,
    sql`update collection_edition set title = 'x'`,
    sql`delete from collection_edition`,
    sql`update collection_operation set digest = 'x'`,
    sql`delete from collection_operation`,
    sql`update collection_document_version set path = 'z' where version_id = ${made.versionId}`,
    sql`update collection_document_version set body_text_id = body_text_id`,
    sql`delete from collection_document_version`,
    sql`delete from document_collection`,
  ];
  for (const statement of denied) {
    assert.equal(await sqlCode(() => db.execute(statement)), '42501');
  }
  // Closing an interval (to_edition only) stays lawful and is already exercised by edits.
  assert.equal(
    await sqlCode(() =>
      db.execute(
        sql`update collection_document_version set to_edition = to_edition where version_id = ${made.versionId}`,
      ),
    ),
    undefined,
  );
});

async function sharedReader() {
  const id = await newCollection();
  committed(await batch(id, [create('a.md', 'first')]));
  const added = await createDocumentCollectionServices().collections.setRole(
    db,
    alice,
    {
      collectionId: id,
      operationId: op(),
      userId: 'bob',
      role: 'reader',
    },
  );
  assert.equal(added.kind, 'grant-added');
  return id;
}

const revokeBob = (id: string) =>
  createDocumentCollectionServices().collections.revoke(db, alice, {
    collectionId: id,
    operationId: op(),
    userId: 'bob',
  });

test('DC-74 a revocation waits for an admitted filesystem read and refuses every read admitted after it commits', async () => {
  const id = await sharedReader();
  let revoke: ReturnType<typeof revokeBob> | undefined;
  let revoked = false;
  const fs = createDocumentCollectionServices().mountEdition(db, {
    edition: { collectionId: id, edition: 1 },
    authorize: async (tx) => {
      const locked = await tx.execute(
        sql`select 1 from collection_grant where collection_id = ${id} and user_id = 'bob' for share`,
      );
      assert.equal(locked.rows.length, 1);
      if (revoke === undefined) {
        revoke = revokeBob(id).finally(() => {
          revoked = true;
        });
        await fx.waitUntilBlocked();
        assert.equal(revoked, false, 'the revoke waits for the read');
      }
    },
  });
  assert.equal(await fs.readFile('/a.md'), 'first');
  assert.equal((await must(revoke)).kind, 'grant-revoked');

  // The revoke committed first: the same provider now refuses, locking authorize included.
  const lockingRefusal = createDocumentCollectionServices().mountEdition(db, {
    edition: { collectionId: id, edition: 1 },
    authorize: async (tx) => {
      const rows = await tx.execute(
        sql`select 1 from collection_grant where collection_id = ${id} and user_id = 'bob' for share`,
      );
      if (rows.rows.length === 0) {
        throw new Error('revoked');
      }
    },
  });
  await assert.rejects(lockingRefusal.readdir('/'), /revoked/);
  assert.deepEqual(
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      bob,
      id,
    ),
    NOT_AVAILABLE_RESULT,
  );
});

test('DC-74 an ordinary read racing a revocation never returns content committed after the revocation', async () => {
  const id = await sharedReader();
  const first = committed(await batch(id, [create('b.md', 'before')])).changed;
  const doc = must(first[0]);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let deleted!: () => void;
  const deletedRow = new Promise<void>((resolve) => (deleted = resolve));
  // The revocation: the member row is deleted but not yet committed.
  const revoking = db.transaction(async (tx) => {
    await tx.execute(
      sql`delete from collection_grant where collection_id = ${id} and user_id = 'bob'`,
    );
    deleted();
    await gate;
  });
  await deletedRow;
  // An edit commits after the revoke began (edition 3), so bob must never see it.
  const edited = committed(
    await createDocumentCollectionServices().writing.editDocument(db, alice, {
      collectionId: id,
      operationId: op(),
      documentId: doc.documentId,
      expectedVersionId: doc.versionId,
      body: 'after revoke',
    }),
  );
  const read = createDocumentCollectionServices().members.readDocument(
    db,
    bob,
    {
      ref: { collectionId: id, edition: edited.edition },
      documentId: doc.documentId,
    },
  );
  await fx.waitUntilBlocked();
  release();
  await revoking;
  assert.deepEqual(await read, NOT_AVAILABLE_RESULT);
});

// ---------------------------------------------------------------- chunk storage

const MAX_BYTES = 8_388_608;

async function chunkCase(label: string, text: string) {
  assert.ok(Buffer.byteLength(text) <= MAX_BYTES, label);
  const id = await newCollection();
  const started = Date.now();
  const made = committed(await batch(id, [create('c.md', text)]));
  const bounds = chunkBounds(text);
  const textId = must(
    (
      await db.execute<{ body_text_id: string }>(
        sql`select body_text_id from collection_document_version where document_id = ${must(made.changed[0]).documentId}`,
      )
    ).rows[0],
  ).body_text_id;
  const stored = (
    await db.execute<{
      chunk_ordinal: number;
      start_cp: number;
      end_cp: number;
      has_tsv: boolean;
    }>(
      sql`select chunk_ordinal, start_cp, end_cp, tsv is not null as has_tsv from collection_search_chunk where collection_id = ${id} and text_id = ${textId} order by chunk_ordinal`,
    )
  ).rows;
  assert.equal(stored.length, bounds.length, label);
  stored.forEach((row, index) => {
    assert.deepEqual(
      [row.chunk_ordinal, row.start_cp, row.end_cp, row.has_tsv],
      [index, must(bounds[index]).startCp, must(bounds[index]).endCp, true],
      `${label} chunk ${String(index)}`,
    );
  });
  const read = await createDocumentCollectionServices().members.readDocument(
    db,
    alice,
    {
      ref: { collectionId: id, edition: 1 },
      documentId: must(made.changed[0]).documentId,
    },
  );
  assert.ok(read.kind === 'ok');
  assert.equal(read.text, text);
  console.log(
    `chunk case ${label}: ${String(Buffer.byteLength(text))} bytes, ${String(stored.length)} chunks, ${String(Date.now() - started)} ms`,
  );
  return { id, textId };
}

test('chunk storage: an 8 MiB body of unique tokens is stored, every chunk present, every token findable, phrases match inside a chunk', async () => {
  const tokens: string[] = [];
  let bytes = 0;
  for (let i = 0; bytes + 9 <= MAX_BYTES; i += 1) {
    const token = `w${String(i).padStart(7, '0')}`;
    tokens.push(token);
    bytes += 9;
  }
  const text = tokens.join(' ') + ' ';
  const { id, textId } = await chunkCase('unique tokens', text);
  const distinct = await count(
    sql`select count(*) n from (select unnest(tsvector_to_array(tsv)) from collection_search_chunk where collection_id = ${id} and text_id = ${textId}) x`,
  );
  assert.equal(distinct, tokens.length);
  // Boundary spot checks plus a phrase inside one chunk.
  for (const probe of [
    must(tokens[0]),
    must(tokens[4095]),
    must(tokens[tokens.length - 1]),
  ]) {
    assert.equal(
      await count(
        sql`select count(*) n from collection_search_chunk where collection_id = ${id} and text_id = ${textId} and tsv @@ to_tsquery('simple', ${probe})`,
      ),
      1,
      probe,
    );
  }
  assert.equal(
    await count(
      sql`select count(*) n from collection_search_chunk where collection_id = ${id} and text_id = ${textId} and tsv @@ phraseto_tsquery('simple', ${`${must(tokens[10])} ${must(tokens[11])}`})`,
    ),
    1,
  );
  // The trigram index serves substring search on the body text.
  assert.equal(
    await count(
      sql`select count(*) n from collection_search_text where collection_id = ${id} and text_id = ${textId} and text like ${`%${must(tokens[500_000])}%`}`,
    ),
    1,
  );
});

test('DC-43 edition changes list added, removed, changed and moved documents in document-id order, a page at a time', async () => {
  const id = await newCollection();
  const made = committed(
    await batch(id, [
      create('a.md', 'a0'),
      create('b.md', 'b0'),
      create('c.md', 'c0'),
    ]),
  ).changed;
  const v = (path: string) => must(made.find((c) => c.path === path));
  const next = committed(
    await batch(id, [
      {
        kind: 'update',
        documentId: v('a.md').documentId,
        expectedVersionId: v('a.md').versionId,
        body: 'a1',
      },
      {
        kind: 'rename',
        documentId: v('b.md').documentId,
        expectedVersionId: v('b.md').versionId,
        path: 'moved/b.md',
      },
      {
        kind: 'remove',
        documentId: v('c.md').documentId,
        expectedVersionId: v('c.md').versionId,
      },
      create('d.md', 'd0'),
    ]),
  );
  const after = (path: string) =>
    must(next.changed.find((c) => c.path === path));
  const d = after('d.md');
  const expected = [
    {
      documentId: v('a.md').documentId,
      before: { versionId: v('a.md').versionId, path: 'a.md' },
      after: { versionId: after('a.md').versionId, path: 'a.md' },
    },
    {
      documentId: v('b.md').documentId,
      before: { versionId: v('b.md').versionId, path: 'b.md' },
      after: {
        versionId: after('moved/b.md').versionId,
        path: 'moved/b.md',
      },
    },
    {
      documentId: v('c.md').documentId,
      before: { versionId: v('c.md').versionId, path: 'c.md' },
      after: null,
    },
    {
      documentId: d.documentId,
      before: null,
      after: { versionId: d.versionId, path: 'd.md' },
    },
  ].sort((x, y) => (x.documentId < y.documentId ? -1 : 1));
  const at = (
    edition: number,
    page: { afterDocumentId?: string; limit: number },
  ) =>
    db.transaction((tx) =>
      snapshot.reading.readEditionChanges(
        tx,
        { collectionId: id, edition },
        page,
      ),
    );

  assert.deepEqual(await at(next.edition, { limit: 100 }), {
    kind: 'ok',
    changes: expected,
  });
  // The first edition lists its creates only; a later edition never leaks into it.
  const first = await at(1, { limit: 100 });
  assert.ok(first.kind === 'ok');
  assert.ok(
    first.changes.every((c) => c.before === null) && first.changes.length === 3,
  );

  // Bounded pages continue by document id without duplicates or gaps.
  const one = await at(next.edition, { limit: 3 });
  assert.ok(one.kind === 'ok');
  assert.deepEqual(one.changes, expected.slice(0, 3));
  const two = await at(next.edition, {
    afterDocumentId: must(one.changes[2]).documentId,
    limit: 3,
  });
  assert.deepEqual(two, { kind: 'ok', changes: expected.slice(3) });

  // Missing editions, and editions of another collection, are not available.
  assert.deepEqual(
    await at(next.edition + 1, { limit: 10 }),
    NOT_AVAILABLE_RESULT,
  );
  assert.deepEqual(await at(0, { limit: 10 }), NOT_AVAILABLE_RESULT);
  const other = await newCollection();
  assert.deepEqual(
    await db.transaction((tx) =>
      snapshot.reading.readEditionChanges(
        tx,
        { collectionId: other, edition: next.edition },
        { limit: 10 },
      ),
    ),
    NOT_AVAILABLE_RESULT,
  );

  // An empty managed checkpoint is an edition with no changes.
  const manager = { scopeId: 'changes-scope', actorId: 'play' };
  const managed = await db.transaction((tx) =>
    createDocumentCollectionServices().managed.createCollection(tx, manager, {
      operationId: op(),
      title: 'Managed',
    }),
  );
  assert.ok(managed.kind === 'created');
  const empty = prepareManagedEdition(manager, {
    collectionId: managed.collectionId,
    operationId: op(),
    baseEdition: 0,
    changes: [],
  });
  assert.ok(empty.kind === 'ok');
  committed(
    await db.transaction((tx) =>
      createDocumentCollectionServices().managed.commitEdition(
        tx,
        manager,
        empty.prepared,
      ),
    ),
  );
  assert.deepEqual(
    await db.transaction((tx) =>
      snapshot.reading.readEditionChanges(
        tx,
        { collectionId: managed.collectionId, edition: 1 },
        { limit: 10 },
      ),
    ),
    { kind: 'ok', changes: [] },
  );
});

test('DC-44 version metadata resolves only exact pairs live at the named edition of that collection', async () => {
  const id = await newCollection();
  const [aRaw, bRaw] = committed(
    await batch(id, [
      { ...create('a.md', 'a0'), title: 'Alpha', labels: ['lore'] },
      { ...create('b.md', 'b0'), title: 'Bravo' },
    ]),
  ).changed;
  const a = must(aRaw);
  const b = must(bRaw);
  const [a1Raw] = committed(
    await batch(id, [
      {
        kind: 'update',
        documentId: a.documentId,
        expectedVersionId: a.versionId,
        title: 'Alpha two',
      },
    ]),
  ).changed;
  const a1 = must(a1Raw);
  const other = await newCollection();
  const [foreignRaw] = committed(
    await batch(other, [create('x.md', 'x')]),
  ).changed;
  const foreign = must(foreignRaw);
  const pair = (
    doc: { documentId: string },
    version: { versionId: string },
  ) => ({
    documentId: doc.documentId,
    versionId: version.versionId,
  });
  const lookup = (
    edition: number,
    pairs: { documentId: string; versionId: string }[],
  ) =>
    db.transaction((tx) =>
      snapshot.reading.readVersionMetadata(
        tx,
        { collectionId: id, edition },
        pairs,
      ),
    );

  // Exact pairs resolve; the version of another edition, another collection, another
  // document or no version at all does not, and discloses nothing.
  assert.deepEqual(
    await lookup(1, [
      pair(a, a),
      pair(a, a1),
      pair(foreign, foreign),
      pair(b, a),
      { documentId: a.documentId, versionId: randomUUID() },
    ]),
    new Map([
      [
        a.documentId,
        { versionId: a.versionId, title: 'Alpha', labels: ['lore'] },
      ],
    ]),
  );
  // A valid and an invalid pair sharing one version id: only the valid pair resolves.
  assert.deepEqual(
    await lookup(1, [pair(b, a), pair(a, a)]),
    new Map([
      [
        a.documentId,
        { versionId: a.versionId, title: 'Alpha', labels: ['lore'] },
      ],
    ]),
  );
  assert.deepEqual(await lookup(1, [pair(b, a)]), new Map());
  assert.deepEqual(
    await lookup(2, [pair(a, a), pair(a, a1), pair(b, b)]),
    new Map([
      [
        a.documentId,
        { versionId: a1.versionId, title: 'Alpha two', labels: ['lore'] },
      ],
      [b.documentId, { versionId: b.versionId, title: 'Bravo', labels: [] }],
    ]),
  );
  assert.deepEqual(await lookup(2, []), new Map());
});
