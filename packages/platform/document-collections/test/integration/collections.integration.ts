// Specification tests of REQUIREMENTS.md (DC-n titles) for collections, membership, edits, managed
// publication, adoption and exact reads, plus implementation tests of chunk storage (no ID).
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import type { Db } from '@offscreen/db';
import {
  prepareManagedEdition,
  type EditResult,
  createDocumentCollectionServices,
} from '../../src/index.js';

import { canonicalDigest } from '../../src/operations/operation-digest.rules.js';
import { prepareBatch } from '../../src/writing/editions/batch.rules.js';
import { must } from '../fixtures/must.js';
import {
  provision,
  sqlErrorCode,
  type CollectionsFixture,
} from '../fixtures/postgres.js';
import { chunkBounds } from '../../src/texts/body.rules.js';

const { adoption } = createDocumentCollectionServices();

const snapshot = createDocumentCollectionServices();

let fx: CollectionsFixture | undefined;
let db: Db;
before(async () => {
  const provisioned = await provision();
  fx = provisioned;
  db = provisioned.runtime;
});
after(async () => {
  await fx?.cleanup();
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

/** Runs one statement as the fixture superuser, for state no operation can set yet. */
async function asSuperuser(text: string, values: unknown[]): Promise<void> {
  const admin = new Client({ connectionString: must(fx).superUrl });
  await admin.connect();
  try {
    await admin.query(text, values);
  } finally {
    await admin.end();
  }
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

test('DC-73 a non-member and a missing collection get the same not-available answer', async () => {
  const id = await newCollection();
  const missing = randomUUID();
  const read = (actor: { userId: string }, collectionId: string) =>
    createDocumentCollectionServices().members.getCurrentEdition(
      db,
      actor,
      collectionId,
    );
  assert.deepEqual(await read(mallory, id), await read(mallory, missing));
  assert.deepEqual(
    await createDocumentCollectionServices().collections.setRole(db, mallory, {
      collectionId: id,
      operationId: op(),
      userId: 'x',
      role: 'reader',
    }),
    await createDocumentCollectionServices().collections.setRole(db, mallory, {
      collectionId: missing,
      operationId: op(),
      userId: 'x',
      role: 'reader',
    }),
  );
});

test('DC-7 DC-75 demoting or revoking the last Owner returns last-owner and changes nothing, also under concurrent demotions', async () => {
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
  const results = await Promise.all([
    createDocumentCollectionServices().collections.setRole(db, alice, {
      collectionId: id,
      operationId: op(),
      userId: 'bob',
      role: 'reader',
    }),
    createDocumentCollectionServices().collections.setRole(db, bob, {
      collectionId: id,
      operationId: op(),
      userId: 'alice',
      role: 'reader',
    }),
  ]);
  assert.equal(
    results.filter((r) => r.kind === 'grant-role-changed').length,
    1,
    JSON.stringify(results),
  );
  assert.equal(
    await count(
      sql`select count(*) n from collection_grant where collection_id = ${id} and role = 'owner'`,
    ),
    1,
  );
});

test('DC-3 DC-4 DC-30 an Owner adds, changes and revokes a role; a repeat replays and a different input under the same id conflicts', async () => {
  const id = await newCollection();
  const grant = (operationId: string, userId: string, role: string) =>
    createDocumentCollectionServices().collections.setRole(db, alice, {
      collectionId: id,
      operationId,
      userId,
      role,
    });
  const operationId = op();
  assert.deepEqual(await grant(operationId, 'bob', 'editor'), {
    kind: 'grant-added',
    replayed: false,
  });
  assert.deepEqual(await grant(operationId, 'bob', 'editor'), {
    kind: 'grant-added',
    replayed: true,
  });
  assert.deepEqual(await grant(operationId, 'bob', 'reader'), {
    kind: 'operation-conflict',
  });
  assert.deepEqual(await members(id), [
    ['alice', 'owner'],
    ['bob', 'editor'],
  ]);
  assert.deepEqual(await grant(op(), 'bob', 'reader'), {
    kind: 'grant-role-changed',
    replayed: false,
  });
  assert.deepEqual(await grant(op(), 'bob', 'reader'), {
    kind: 'grant-unchanged',
    replayed: false,
  });
  const revokeId = op();
  const revoke = (userId: string, operationId = op()) =>
    createDocumentCollectionServices().collections.revoke(db, alice, {
      collectionId: id,
      operationId,
      userId,
    });
  assert.deepEqual(await revoke('bob', revokeId), {
    kind: 'grant-revoked',
    replayed: false,
  });
  assert.deepEqual(await revoke('bob', revokeId), {
    kind: 'grant-revoked',
    replayed: true,
  });
  assert.deepEqual(await revoke('bob'), {
    kind: 'grant-unchanged',
    replayed: false,
  });
  assert.deepEqual(await members(id), [['alice', 'owner']]);
});

test('DC-5 DC-6 an Editor changes content; a non-Owner changing membership or a Reader editing gets forbidden and nothing changes', async () => {
  const id = await newCollection();
  for (const [userId, role] of [
    ['bob', 'editor'],
    ['carl', 'reader'],
  ] as const) {
    await createDocumentCollectionServices().collections.setRole(db, alice, {
      collectionId: id,
      operationId: op(),
      userId,
      role,
    });
  }
  const before = await members(id);
  for (const actor of [bob, { userId: 'carl' }]) {
    assert.deepEqual(
      await createDocumentCollectionServices().collections.setRole(db, actor, {
        collectionId: id,
        operationId: op(),
        userId: 'carol',
        role: 'reader',
      }),
      { kind: 'forbidden' },
    );
    assert.deepEqual(
      await createDocumentCollectionServices().collections.revoke(db, actor, {
        collectionId: id,
        operationId: op(),
        userId: 'alice',
      }),
      { kind: 'forbidden' },
    );
  }
  assert.deepEqual(await members(id), before);
  assert.deepEqual(
    await batch(id, [create('a.md', 'x')], { actor: { userId: 'carl' } }),
    { kind: 'forbidden' },
  );
  const head =
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      alice,
      id,
    );
  assert.ok(head.kind === 'ok' && head.edition === 0, 'nothing committed');
  assert.equal(
    (await batch(id, [create('a.md', 'x')], { actor: bob })).kind,
    'committed',
  );
});

test('DC-31 a repeat resolves for a demoted member and after retirement; a former member gets not-available', async () => {
  const id = await newCollection();
  await createDocumentCollectionServices().collections.setRole(db, alice, {
    collectionId: id,
    operationId: op(),
    userId: 'bob',
    role: 'owner',
  });
  // Bob writes a grant and an edit while he is an Owner.
  const grantInput = {
    collectionId: id,
    operationId: op(),
    userId: 'carol',
    role: 'reader',
  };
  assert.equal(
    (
      await createDocumentCollectionServices().collections.setRole(
        db,
        bob,
        grantInput,
      )
    ).kind,
    'grant-added',
  );
  const editInput = {
    collectionId: id,
    operationId: op(),
    baseEdition: 0,
    changes: [create('b.md', 'by bob')],
  };
  const edited = committed(
    await createDocumentCollectionServices().writing.applyBatch(
      db,
      bob,
      editInput,
    ),
  );

  // Demoted to Reader: both repeats still resolve to the stored outcome.
  await createDocumentCollectionServices().collections.setRole(db, alice, {
    collectionId: id,
    operationId: op(),
    userId: 'bob',
    role: 'reader',
  });
  assert.deepEqual(
    await createDocumentCollectionServices().collections.setRole(
      db,
      bob,
      grantInput,
    ),
    {
      kind: 'grant-added',
      replayed: true,
    },
  );
  assert.deepEqual(
    await createDocumentCollectionServices().writing.applyBatch(
      db,
      bob,
      editInput,
    ),
    {
      ...edited,
      replayed: true,
    },
  );

  // Retired: the Owner's own repeat still resolves.
  const aliceInput = {
    collectionId: id,
    operationId: op(),
    baseEdition: edited.edition,
    changes: [create('a.md', 'by alice')],
  };
  const aliceEdit = committed(
    await createDocumentCollectionServices().writing.applyBatch(
      db,
      alice,
      aliceInput,
    ),
  );
  assert.equal(
    (
      await createDocumentCollectionServices().collections.retire(db, alice, {
        collectionId: id,
        operationId: op(),
      })
    ).kind,
    'collection-retired',
  );
  assert.deepEqual(
    await createDocumentCollectionServices().writing.applyBatch(
      db,
      alice,
      aliceInput,
    ),
    {
      ...aliceEdit,
      replayed: true,
    },
  );
  await asSuperuser(
    'update document_collection set retired_at = null where id = $1',
    [id],
  );

  // Revoked: a former member's repeat is not available.
  assert.equal(
    (
      await createDocumentCollectionServices().collections.revoke(db, alice, {
        collectionId: id,
        operationId: op(),
        userId: 'bob',
      })
    ).kind,
    'grant-revoked',
  );
  assert.deepEqual(
    await createDocumentCollectionServices().collections.setRole(
      db,
      bob,
      grantInput,
    ),
    NOT_AVAILABLE_RESULT,
  );
  assert.deepEqual(
    await createDocumentCollectionServices().writing.applyBatch(
      db,
      bob,
      editInput,
    ),
    NOT_AVAILABLE_RESULT,
  );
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

test('DC-21 DC-24 DC-28 A to B to A makes a third version, the first expectation fails, and the same body is a recorded no-op', async () => {
  const id = await newCollection();
  const first = must(
    committed(await batch(id, [create('n.md', 'A')])).changed[0],
  );
  const toB = must(
    committed(
      await createDocumentCollectionServices().writing.editDocument(db, alice, {
        collectionId: id,
        operationId: op(),
        documentId: first.documentId,
        expectedVersionId: first.versionId,
        body: 'B',
      }),
    ).changed[0],
  );
  const backToA = must(
    committed(
      await createDocumentCollectionServices().writing.editDocument(db, alice, {
        collectionId: id,
        operationId: op(),
        documentId: first.documentId,
        expectedVersionId: toB.versionId,
        body: 'A',
      }),
    ).changed[0],
  );
  assert.notEqual(backToA.versionId, first.versionId);
  const stale = await createDocumentCollectionServices().writing.editDocument(
    db,
    alice,
    {
      collectionId: id,
      operationId: op(),
      documentId: first.documentId,
      expectedVersionId: first.versionId,
      body: 'C',
    },
  );
  assert.deepEqual(stale, {
    kind: 'conflict',
    reason: 'version',
    documentId: first.documentId,
  });
  const sameBody = {
    collectionId: id,
    operationId: op(),
    documentId: first.documentId,
    expectedVersionId: backToA.versionId,
    body: 'A',
  };
  assert.deepEqual(
    await createDocumentCollectionServices().writing.editDocument(
      db,
      alice,
      sameBody,
    ),
    {
      kind: 'no-op',
      replayed: false,
    },
  );
  // The operation id is spent on the no-op outcome.
  assert.deepEqual(
    await createDocumentCollectionServices().writing.editDocument(
      db,
      alice,
      sameBody,
    ),
    {
      kind: 'no-op',
      replayed: true,
    },
  );
  assert.deepEqual(
    await createDocumentCollectionServices().writing.editDocument(db, alice, {
      ...sameBody,
      body: 'D',
    }),
    {
      kind: 'operation-conflict',
    },
  );
  const head =
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      alice,
      id,
    );
  assert.ok(head.kind === 'ok');
  assert.equal(head.edition, 3);
  // Three versions, each with its body; untraced: equal bodies share one content row (A and B only).
  assert.equal(
    await count(
      sql`select count(*) n from collection_document_version v join stored_text c on c.scope_id = v.collection_id and c.id = v.body_text_id where v.collection_id = ${id}`,
    ),
    3,
  );
  assert.equal(
    await count(sql`select count(*) n from stored_text where scope_id = ${id}`),
    2,
  );
});

test('DC-21 DC-23 DC-75 concurrent edits of one version: exactly one wins; an edit of another document commits', async () => {
  const id = await newCollection();
  const made = committed(
    await batch(id, [create('x.md', 'x0'), create('y.md', 'y0')]),
  );
  const x = must(made.changed.find((c) => c.path === 'x.md'));
  const y = must(made.changed.find((c) => c.path === 'y.md'));
  const edits = await Promise.all(
    ['x1', 'x2'].map((body) =>
      createDocumentCollectionServices().writing.editDocument(db, alice, {
        collectionId: id,
        operationId: op(),
        documentId: x.documentId,
        expectedVersionId: x.versionId,
        body,
      }),
    ),
  );
  assert.deepEqual(edits.map((e) => e.kind).sort(), ['committed', 'conflict']);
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

test('DC-22 DC-23 DC-30 a batch needs its exact base unless it edits one existing document; a committed batch replays after its base moved', async () => {
  const id = await newCollection();
  const [aRaw, bRaw] = committed(
    await batch(id, [create('a.md', 'a0'), create('b.md', 'b0')]),
  ).changed;
  const a = must(aRaw);
  const b = must(bRaw);
  const effects = async () => ({
    editions: await count(
      sql`select count(*) n from collection_edition where collection_id = ${id}`,
    ),
    receipts: await count(
      sql`select count(*) n from collection_operation where collection_id = ${id}`,
    ),
    versions: await count(
      sql`select count(*) n from collection_document_version where collection_id = ${id}`,
    ),
    contents: await count(
      sql`select count(*) n from stored_text where scope_id = ${id}`,
    ),
  });
  const before = await effects();
  const update = (doc: typeof a, body: string) => ({
    kind: 'update',
    documentId: doc.documentId,
    expectedVersionId: doc.versionId,
    body,
  });
  const baseless = (changes: unknown[], extra: object = {}) =>
    createDocumentCollectionServices().writing.applyBatch(db, alice, {
      collectionId: id,
      operationId: op(),
      changes,
      ...extra,
    });
  const refused = (result: EditResult) => {
    assert.equal(result.kind, 'invalid-input', JSON.stringify(result));
  };

  // A multi-document batch, a create, a restore and an edition title have no version CAS.
  refused(await baseless([update(a, 'a1'), update(b, 'b1')]));
  refused(await baseless([create('c.md', 'c0')]));
  refused(await baseless([update(a, 'a1')], { title: 'Renamed' }));
  assert.deepEqual(await effects(), before, 'a refusal leaves no effect');

  // A valid exact base commits; a stale one conflicts.
  const bothInput = {
    collectionId: id,
    operationId: op(),
    baseEdition: 1,
    changes: [update(a, 'a1'), update(b, 'b1')],
  };
  const both = committed(
    await createDocumentCollectionServices().writing.applyBatch(
      db,
      alice,
      bothInput,
    ),
  );
  assert.deepEqual(
    await batch(id, [create('d.md', 'd0')], { baseEdition: 1 }),
    { kind: 'conflict', reason: 'base-edition' },
  );
  const a1 = must(both.changed.find((c) => c.documentId === a.documentId));
  const b1 = must(both.changed.find((c) => c.documentId === b.documentId));

  // A single existing-document edit needs no base: update, rename and remove are independent.
  const a2 = must(committed(await baseless([update(a1, 'a2')])).changed[0]);
  committed(
    await baseless([
      {
        kind: 'rename',
        documentId: b1.documentId,
        expectedVersionId: b1.versionId,
        path: 'b2.md',
      },
    ]),
  );
  const removed = committed(
    await baseless([
      {
        kind: 'remove',
        documentId: a.documentId,
        expectedVersionId: a2.versionId,
      },
    ]),
  );
  refused(await baseless([{ kind: 'restore', documentId: a.documentId }]));
  committed(
    await batch(id, [{ kind: 'restore', documentId: a.documentId }], {
      baseEdition: removed.edition,
    }),
  );
  // The base edition 1 is long gone; the repeat still returns the committed edition.
  assert.deepEqual(
    await createDocumentCollectionServices().writing.applyBatch(
      db,
      alice,
      bothInput,
    ),
    {
      ...both,
      replayed: true,
    },
  );
});

// Untraced (no statement): a receipt written before the exact-base rule existed still replays.
test('a baseless batch committed before the exact-base rule replays exactly and conflicts on a change', async () => {
  const id = await newCollection();
  const effects = async () => ({
    editions: await count(
      sql`select count(*) n from collection_edition where collection_id = ${id}`,
    ),
    receipts: await count(
      sql`select count(*) n from collection_operation where collection_id = ${id}`,
    ),
  });
  const legacyOp = op();
  const legacy = {
    collectionId: id,
    operationId: legacyOp,
    changes: [create('legacy-1.md', 'l1'), create('legacy-2.md', 'l2')],
  };
  const head =
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      alice,
      id,
    );
  assert.ok(head.kind === 'ok');
  const original = committed(
    await createDocumentCollectionServices().writing.applyBatch(db, alice, {
      ...legacy,
      baseEdition: head.edition,
    }),
  );
  const prepared = prepareBatch(legacy);
  assert.ok(prepared.kind === 'ok');
  await asSuperuser(
    'update collection_operation set digest = $1 where collection_id = $2 and operation_id = $3',
    [
      canonicalDigest('edit-batch', alice, prepared.batch.digestInput),
      id,
      legacyOp,
    ],
  );
  const editions = await effects();
  const replayed = committed(
    await createDocumentCollectionServices().writing.applyBatch(
      db,
      alice,
      legacy,
    ),
  );
  assert.equal(replayed.replayed, true);
  assert.equal(replayed.edition, original.edition);
  assert.deepEqual(replayed.changed, original.changed);
  assert.deepEqual(
    await createDocumentCollectionServices().writing.applyBatch(db, alice, {
      ...legacy,
      changes: [create('legacy-1.md', 'other')],
    }),
    { kind: 'operation-conflict' },
  );
  assert.deepEqual(
    await effects(),
    editions,
    'replay and conflict add nothing',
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

test('DC-63 DC-64 adoption admission needs a current role on an active ordinary collection and an existing edition', async () => {
  const id = await newCollection();
  const pin = { collectionId: id, edition: 0 };
  assert.deepEqual(
    await db.transaction((tx) =>
      adoption.requireAdoptableEdition(tx, alice, pin),
    ),
    { kind: 'ok', pin, title: 'Story' },
  );
  const pins = () =>
    count(
      sql`select count(*) n from collection_indexed_edition where collection_id = ${id}`,
    );
  const recorded = await pins();
  assert.deepEqual(
    await db.transaction((tx) =>
      adoption.requireAdoptableEdition(tx, mallory, pin),
    ),
    { kind: 'not-available' },
  );
  assert.deepEqual(
    await db.transaction((tx) =>
      adoption.requireAdoptableEdition(tx, alice, { ...pin, edition: 9 }),
    ),
    { kind: 'not-available' },
  );
  assert.equal(await pins(), recorded, 'a refusal records nothing');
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

test('DC-39 DC-40 DC-41 exact edition reads, listing and a UTF-16 range over a 2.6 MB body; a missing edition is not available', async () => {
  const id = await newCollection();
  const body = 'prose line 😀 with text\n'.repeat(110_000); // about 2.6 MB
  assert.ok(Buffer.byteLength(body) > 2_500_000);
  const made = committed(
    await batch(id, [create('big.md', body), create('small.md', 's0')]),
  ).changed;
  const big = must(made.find((c) => c.path === 'big.md'));
  committed(
    await createDocumentCollectionServices().writing.editDocument(db, alice, {
      collectionId: id,
      operationId: op(),
      documentId: big.documentId,
      expectedVersionId: big.versionId,
      body: `${body}tail`,
    }),
  );

  const old = await createDocumentCollectionServices().members.readDocument(
    db,
    alice,
    {
      ref: { collectionId: id, edition: 1 },
      documentId: big.documentId,
    },
  );
  assert.ok(old.kind === 'ok');
  assert.equal(old.text, body);
  assert.equal(old.utf16Length, body.length);
  const now = await createDocumentCollectionServices().members.readDocument(
    db,
    alice,
    {
      ref: { collectionId: id, edition: 2 },
      documentId: big.documentId,
    },
  );
  assert.ok(now.kind === 'ok' && now.text.endsWith('tail'));

  const start = body.indexOf('😀', 1_000_000);
  const range = await createDocumentCollectionServices().members.readDocument(
    db,
    alice,
    {
      ref: { collectionId: id, edition: 1 },
      documentId: big.documentId,
      range: { start, end: start + 2 },
    },
  );
  assert.deepEqual(range.kind === 'ok' && range.text, '😀');
  assert.deepEqual(
    await createDocumentCollectionServices().members.readDocument(db, alice, {
      ref: { collectionId: id, edition: 1 },
      documentId: big.documentId,
      range: { start: start + 1, end: start + 3 },
    }),
    { kind: 'invalid-range' },
  );

  const listed = await createDocumentCollectionServices().members.listDocuments(
    db,
    alice,
    {
      ref: { collectionId: id, edition: 1 },
    },
  );
  assert.ok(listed.kind === 'ok');
  assert.deepEqual(
    listed.documents.map((d) => d.path),
    ['big.md', 'small.md'],
  );
  assert.deepEqual(
    await createDocumentCollectionServices().members.listDocuments(
      db,
      mallory,
      { ref: { collectionId: id, edition: 1 } },
    ),
    { kind: 'not-available' },
  );
  assert.deepEqual(
    await createDocumentCollectionServices().members.listDocuments(db, alice, {
      ref: { collectionId: id, edition: 99 },
    }),
    { kind: 'not-available' },
  );
  assert.deepEqual(
    await createDocumentCollectionServices().members.readDocument(db, alice, {
      ref: { collectionId: id, edition: 99 },
      documentId: big.documentId,
    }),
    { kind: 'not-available' },
  );
});

test('DC-47 DC-60 DC-61 DC-62 DC-77 the filesystem view reads after authorize in one repeatable-read transaction, refuses writes and reports read documents', async () => {
  const id = await newCollection();
  const made = committed(
    await batch(id, [
      create('top.md', 'top'),
      create('dir/a.md', 'aa'),
      create('dir/sub/b.md', 'bbb'),
    ]),
  ).changed;
  const seen: string[] = [];
  const reads: { documentId: string; path: string }[] = [];
  const fs = createDocumentCollectionServices().mountEdition(db, {
    edition: { collectionId: id, edition: 1 },
    onRead: (read) => reads.push({ ...read }),
    authorize: async (tx) => {
      const mode = await tx.execute<{
        transaction_read_only: string;
        transaction_isolation: string;
      }>(
        sql`select current_setting('transaction_read_only') as transaction_read_only, current_setting('transaction_isolation') as transaction_isolation`,
      );
      seen.push(
        `${String(mode.rows[0]?.transaction_read_only)}/${String(mode.rows[0]?.transaction_isolation)}`,
      );
    },
  });
  assert.equal(await fs.readFile('/dir/a.md'), 'aa');
  const a = must(made.find((c) => c.path === 'dir/a.md'));
  assert.deepEqual(reads, [{ documentId: a.documentId, path: 'dir/a.md' }]);
  assert.equal(await fs.exists('/dir'), true);
  assert.equal(await fs.exists('/nope'), false);
  const stat = await fs.stat('/dir/sub/b.md');
  assert.deepEqual(
    [stat.type, stat.size, stat.path],
    ['file', 3, '/dir/sub/b.md'],
  );
  assert.ok(
    stat.modifiedAt instanceof Date && !Number.isNaN(stat.modifiedAt.getTime()),
  );
  assert.deepEqual(await fs.readdir('/'), [
    { name: 'dir', type: 'directory' },
    { name: 'top.md', type: 'file', size: 3 },
  ]);
  // Recursive naming mirrors Mastra's LocalFilesystem: relative paths, directories before children.
  assert.deepEqual(
    (await fs.readdir('/', { recursive: true })).map((e) => e.name),
    ['dir', 'dir/a.md', 'dir/sub', 'dir/sub/b.md', 'top.md'],
  );
  assert.deepEqual(
    (await fs.readdir('/', { recursive: true, maxDepth: 1 })).map(
      (e) => e.name,
    ),
    ['dir', 'dir/a.md', 'dir/sub', 'top.md'],
  );
  assert.ok(
    seen.length >= 6 && seen.every((entry) => entry === 'off/repeatable read'),
    seen.join(),
  );
  await assert.rejects(
    fs.writeFile('/x', 'y'),
    /ermission|read-only|not permitted/i,
  );
  assert.equal('resolveAbsolutePath' in fs, false);
  assert.doesNotMatch(
    JSON.stringify([stat, await fs.getInfo?.()]),
    /\/home|\/tmp|\/var/,
  );

  const refusing = createDocumentCollectionServices().mountEdition(db, {
    edition: { collectionId: id, edition: 1 },
    authorize: () => Promise.reject(new Error('not authorized')),
  });
  await assert.rejects(refusing.readFile('/top.md'), /not authorized/);
  await assert.rejects(refusing.readdir('/'), /not authorized/);
});

const stillPending = async (promise: Promise<unknown>, ms = 400) => {
  const marker = Symbol('pending');
  const winner = await Promise.race([
    promise.then(
      () => 'settled',
      () => 'settled',
    ),
    new Promise((resolve) =>
      setTimeout(() => {
        resolve(marker);
      }, ms),
    ),
  ]);
  return winner === marker;
};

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
  let blockedDuringRead = false;
  const fs = createDocumentCollectionServices().mountEdition(db, {
    edition: { collectionId: id, edition: 1 },
    authorize: async (tx) => {
      const locked = await tx.execute(
        sql`select 1 from collection_grant where collection_id = ${id} and user_id = 'bob' for share`,
      );
      assert.equal(locked.rows.length, 1);
      if (revoke === undefined) {
        revoke = revokeBob(id);
        blockedDuringRead = await stillPending(revoke);
      }
    },
  });
  assert.equal(await fs.readFile('/a.md'), 'first');
  assert.equal(blockedDuringRead, true, 'revoke must wait for the read');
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
  assert.equal(await stillPending(read), true, 'read waits on the member row');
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

test('chunk storage: one repeated token and one very long line are stored with no position overflow', async () => {
  const repeated = await chunkCase('repeated token', 'foo '.repeat(2_000_000));
  const overflow = await db.execute<{
    max_pos: number;
    max_per_lexeme: number;
  }>(sql`
    select max(p) as max_pos, max(array_length(u.positions, 1)) as max_per_lexeme
    from collection_search_chunk c, unnest(c.tsv) u, unnest(u.positions) p where c.collection_id = ${repeated.id} and c.text_id = ${repeated.textId}`);
  assert.ok(must(overflow.rows[0]).max_pos <= 16_383);
  assert.ok(must(overflow.rows[0]).max_per_lexeme <= 256);
  assert.equal(
    (await count(
      sql`select count(*) n from collection_search_chunk where collection_id = ${repeated.id} and text_id = ${repeated.textId} and tsv @@ phraseto_tsquery('simple', 'foo foo')`,
    )) > 0,
    true,
  );
  await chunkCase('very long line', `${'x'.repeat(3_000_000)} tail`);
});

test('chunk storage: the extension and the GIN indexes exist', async () => {
  assert.equal(
    await count(
      sql`select count(*) n from pg_extension where extname = 'pg_trgm'`,
    ),
    1,
  );
  assert.equal(
    await count(
      sql`select count(*) n from pg_indexes where indexname in ('collection_search_chunk_tsv_idx', 'collection_search_text_trgm_idx')`,
    ),
    2,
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
      after: { versionId: after('moved/b.md').versionId, path: 'moved/b.md' },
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

test('DC-28 DC-30 a title change alone commits an edition; the same title again is a no-op', async () => {
  const id = await newCollection();
  const [aRaw] = committed(await batch(id, [create('a.md', 'a0')])).changed;
  const a = must(aRaw);
  const head = async () => {
    const current =
      await createDocumentCollectionServices().members.getCurrentEdition(
        db,
        alice,
        id,
      );
    assert.ok(current.kind === 'ok');
    return current.edition;
  };
  const rows = async () => ({
    versions: await count(
      sql`select count(*) n from collection_document_version where collection_id = ${id}`,
    ),
    contents: await count(
      sql`select count(*) n from stored_text where scope_id = ${id}`,
    ),
  });
  const sameBody = {
    kind: 'update',
    documentId: a.documentId,
    expectedVersionId: a.versionId,
    body: 'a0',
  };
  const before = await rows();
  const base = await head();
  const retitle = {
    collectionId: id,
    operationId: op(),
    baseEdition: base,
    title: 'Renamed',
    changes: [sameBody],
  };
  const first = committed(
    await createDocumentCollectionServices().writing.applyBatch(
      db,
      alice,
      retitle,
    ),
  );
  assert.equal(first.edition, base + 1);
  assert.deepEqual(first.changed, []);
  assert.deepEqual(await rows(), before, 'no document version or content row');
  const [edition] = (
    await db.execute<{ title: string }>(
      sql`select title from collection_edition where collection_id = ${id} and edition = ${first.edition}`,
    )
  ).rows;
  assert.equal(edition?.title, 'Renamed');
  // Replay returns the original outcome.
  assert.deepEqual(
    await createDocumentCollectionServices().writing.applyBatch(
      db,
      alice,
      retitle,
    ),
    {
      ...first,
      replayed: true,
    },
  );
  // The same title again is a no-op, and a stale base conflicts.
  assert.deepEqual(
    await createDocumentCollectionServices().writing.applyBatch(db, alice, {
      ...retitle,
      operationId: op(),
      baseEdition: first.edition,
    }),
    { kind: 'no-op', replayed: false },
  );
  assert.deepEqual(
    await createDocumentCollectionServices().writing.applyBatch(db, alice, {
      ...retitle,
      operationId: op(),
      title: 'Again',
    }),
    { kind: 'conflict', reason: 'base-edition' },
  );
  assert.equal(await head(), first.edition);
});
