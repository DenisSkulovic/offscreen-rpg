// Specification tests of REQUIREMENTS.md (DC-n titles) for built statements that had no test:
// creation and batch refusals, member reads, retirement effects, identities, the catalogue,
// frozen adoption and page bounds. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import type { Db } from '@offscreen/db';
import {
  type EditResult,
  createDocumentCollectionServices,
  type ListCollectionsOptions,
} from '../../src/index.js';
import type { GrantResult } from '../../src/collections/collection.types.js';
import { must } from '../fixtures/must.js';
import { provision, type CollectionsFixture } from '../fixtures/postgres.js';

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

interface Actor {
  readonly userId: string;
}
const op = () => randomUUID();
/** A fresh account per test, so catalogue and membership state never leak between tests. */
const user = (name: string): Actor => ({
  userId: `${name}-${randomUUID().slice(0, 8)}`,
});
const NOT_AVAILABLE = { kind: 'not-available' };
const allow = (): Promise<void> => Promise.resolve();

async function newCollection(owner: Actor, title = 'Story'): Promise<string> {
  const result = await createDocumentCollectionServices().collections.create(
    db,
    owner,
    {
      operationId: op(),
      title,
    },
  );
  assert.ok(result.kind === 'created', JSON.stringify(result));
  return result.collectionId;
}

const create = (path: string, body: string) => ({
  kind: 'create',
  path,
  title: path,
  mediaType: 'text/markdown',
  body,
});

function committed(result: EditResult) {
  assert.ok(result.kind === 'committed', JSON.stringify(result));
  return result;
}

async function headOf(owner: Actor, collectionId: string): Promise<number> {
  const head =
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      owner,
      collectionId,
    );
  assert.ok(head.kind === 'ok', JSON.stringify(head));
  return head.edition;
}

/** One batch on the current head, as `actor`. */
async function commitAs(
  actor: Actor,
  collectionId: string,
  changes: unknown[],
  extra: object = {},
): Promise<EditResult> {
  return createDocumentCollectionServices().writing.applyBatch(db, actor, {
    collectionId,
    operationId: op(),
    baseEdition: await headOf(actor, collectionId),
    changes,
    ...extra,
  });
}

async function grant(
  owner: Actor,
  collectionId: string,
  member: Actor,
  role: 'owner' | 'editor' | 'reader',
): Promise<void> {
  const result = await createDocumentCollectionServices().collections.setRole(
    db,
    owner,
    {
      collectionId,
      operationId: op(),
      userId: member.userId,
      role,
    },
  );
  assert.equal(result.kind, 'grant-added');
}

async function retire(owner: Actor, collectionId: string): Promise<void> {
  const result = await createDocumentCollectionServices().collections.retire(
    db,
    owner,
    {
      collectionId,
      operationId: op(),
    },
  );
  assert.equal(result.kind, 'collection-retired', JSON.stringify(result));
}

const count = async (query: ReturnType<typeof sql>) =>
  Number((await db.execute<{ n: string }>(query)).rows[0]?.n);

/** Every row a collection owns, by table: a refusal or a retirement changes none of them. */
const footprint = async (collectionId: string) => ({
  editions: await count(
    sql`select count(*) n from collection_edition where collection_id = ${collectionId}`,
  ),
  versions: await count(
    sql`select count(*) n from collection_document_version where collection_id = ${collectionId}`,
  ),
  contents: await count(
    sql`select count(*) n from stored_text where scope_id = ${collectionId}`,
  ),
  members: await count(
    sql`select count(*) n from collection_grant where collection_id = ${collectionId}`,
  ),
  receipts: await count(
    sql`select count(*) n from collection_operation where collection_id = ${collectionId}`,
  ),
});

const catalogue = async (actor: Actor, options: ListCollectionsOptions) => {
  const page = await createDocumentCollectionServices().collections.list(
    db,
    actor,
    options,
  );
  assert.ok(page.kind === 'ok', JSON.stringify(page));
  return page;
};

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

test('DC-5 DC-29 DC-46 Readers and Editors read every retained edition; an Editor edits; a non-member gets not-available', async () => {
  const owner = user('owner');
  const editor = user('editor');
  const reader = user('reader');
  const stranger = user('stranger');
  const id = await newCollection(owner, 'Shared');
  await grant(owner, id, editor, 'editor');
  await grant(owner, id, reader, 'reader');
  const one = committed(await commitAs(owner, id, [create('a.md', 'one')]));
  const doc = must(one.changed[0]);
  committed(
    await createDocumentCollectionServices().writing.editDocument(db, editor, {
      collectionId: id,
      operationId: op(),
      documentId: doc.documentId,
      expectedVersionId: doc.versionId,
      body: 'two',
    }),
  );
  const ref = (edition: number) => ({ collectionId: id, edition });

  for (const member of [editor, reader]) {
    const head =
      await createDocumentCollectionServices().members.getCurrentEdition(
        db,
        member,
        id,
      );
    assert.ok(head.kind === 'ok');
    assert.deepEqual([head.edition, head.title], [2, 'Shared']);
    for (const [edition, text] of [
      [1, 'one'],
      [2, 'two'],
    ] as const) {
      const read =
        await createDocumentCollectionServices().members.readDocument(
          db,
          member,
          {
            ref: ref(edition),
            documentId: doc.documentId,
          },
        );
      assert.ok(read.kind === 'ok' && read.text === text);
      const listed =
        await createDocumentCollectionServices().members.listDocuments(
          db,
          member,
          { ref: ref(edition) },
        );
      assert.ok(listed.kind === 'ok');
      assert.deepEqual(
        listed.documents.map((d) => d.path),
        ['a.md'],
      );
    }
    const history =
      await createDocumentCollectionServices().members.listDocumentHistory(
        db,
        member,
        {
          collectionId: id,
          documentId: doc.documentId,
        },
      );
    assert.ok(history.kind === 'ok');
    assert.deepEqual(
      history.versions.map((v) => v.fromEdition),
      [2, 1],
    );
  }

  assert.deepEqual(
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      stranger,
      id,
    ),
    NOT_AVAILABLE,
  );
  assert.deepEqual(
    await createDocumentCollectionServices().members.readDocument(
      db,
      stranger,
      {
        ref: ref(1),
        documentId: doc.documentId,
      },
    ),
    NOT_AVAILABLE,
  );
  assert.deepEqual(
    await createDocumentCollectionServices().members.listDocuments(
      db,
      stranger,
      { ref: ref(1) },
    ),
    NOT_AVAILABLE,
  );
  assert.deepEqual(
    await createDocumentCollectionServices().members.listDocumentHistory(
      db,
      stranger,
      {
        collectionId: id,
        documentId: doc.documentId,
      },
    ),
    NOT_AVAILABLE,
  );
});

test('DC-8 DC-30 an Owner retires and restores a collection; restoration keeps its editions, members and visibility', async () => {
  const owner = user('owner');
  const reader = user('reader');
  const id = await newCollection(owner);
  await grant(owner, id, reader, 'reader');
  committed(await commitAs(owner, id, [create('a.md', 'kept')]));
  const before = await footprint(id);
  const retiring = { collectionId: id, operationId: op() };

  const retired = await createDocumentCollectionServices().collections.retire(
    db,
    owner,
    retiring,
  );
  assert.deepEqual(retired, { kind: 'collection-retired', replayed: false });
  assert.deepEqual(
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      reader,
      id,
    ),
    NOT_AVAILABLE,
  );
  // A repeat returns the original outcome and has no new effect.
  assert.deepEqual(
    await createDocumentCollectionServices().collections.retire(
      db,
      owner,
      retiring,
    ),
    {
      kind: 'collection-retired',
      replayed: true,
    },
  );

  const restored = await createDocumentCollectionServices().collections.restore(
    db,
    owner,
    {
      collectionId: id,
      operationId: op(),
    },
  );
  assert.deepEqual(restored, { kind: 'collection-restored', replayed: false });
  assert.equal(await headOf(reader, id), 1);
  const listed = await createDocumentCollectionServices().members.listDocuments(
    db,
    reader,
    {
      ref: { collectionId: id, edition: 1 },
    },
  );
  assert.ok(listed.kind === 'ok');
  assert.deepEqual(
    listed.documents.map((d) => d.path),
    ['a.md'],
  );
  // Retiring and restoring add only their two receipts.
  assert.deepEqual(await footprint(id), {
    ...before,
    receipts: before.receipts + 2,
  });
  const [root] = (
    await db.execute<{ is_public: boolean; retired_at: string | null }>(
      sql`select is_public, retired_at from document_collection where id = ${id}`,
    )
  ).rows;
  assert.deepEqual(root, { is_public: false, retired_at: null });
});

test('DC-8 DC-6 retiring a retired or restoring an active collection is unchanged; a non-Owner member is forbidden; a non-member gets not-available', async () => {
  const owner = user('owner');
  const editor = user('editor');
  const id = await newCollection(owner);
  await grant(owner, id, editor, 'editor');
  const lifecycle = (
    change: 'retire' | 'restore',
    actor: Actor,
    collectionId = id,
  ) =>
    createDocumentCollectionServices().collections[change](db, actor, {
      collectionId,
      operationId: op(),
    });

  assert.deepEqual(await lifecycle('restore', owner), {
    kind: 'unchanged',
    replayed: false,
  });
  assert.deepEqual(await lifecycle('retire', editor), {
    kind: 'forbidden',
  });
  assert.deepEqual(await lifecycle('retire', user('stranger')), NOT_AVAILABLE);
  assert.deepEqual(
    await lifecycle('retire', owner, randomUUID()),
    NOT_AVAILABLE,
  );
  await retire(owner, id);
  assert.deepEqual(await lifecycle('retire', owner), {
    kind: 'unchanged',
    replayed: false,
  });
  assert.deepEqual(await lifecycle('restore', editor), {
    kind: 'forbidden',
  });
  assert.equal(
    (
      await createDocumentCollectionServices().collections.retire(db, owner, {
        collectionId: id,
        operationId: 'x',
      })
    ).kind,
    'invalid-input',
  );
});

test('DC-9 a retired collection: Owners read, other members get not-available, writes get retired, no adoption, out of the catalogue, nothing deleted', async () => {
  const owner = user('owner');
  const editor = user('editor');
  const reader = user('reader');
  const id = await newCollection(owner, 'Retiring');
  await grant(owner, id, editor, 'editor');
  await grant(owner, id, reader, 'reader');
  const doc = must(
    committed(await commitAs(owner, id, [create('a.md', 'kept')])).changed[0],
  );
  await retire(owner, id);
  const before = await footprint(id);
  const ref = { collectionId: id, edition: 1 };

  // Owners inspect every retained edition.
  assert.equal(await headOf(owner, id), 1);
  const read = await createDocumentCollectionServices().members.readDocument(
    db,
    owner,
    {
      ref,
      documentId: doc.documentId,
    },
  );
  assert.ok(read.kind === 'ok' && read.text === 'kept');
  const genesis =
    await createDocumentCollectionServices().members.listDocuments(db, owner, {
      ref: { collectionId: id, edition: 0 },
    });
  assert.deepEqual(genesis, { kind: 'ok', documents: [] });

  // Other members read nothing.
  for (const member of [editor, reader]) {
    assert.deepEqual(
      await createDocumentCollectionServices().members.getCurrentEdition(
        db,
        member,
        id,
      ),
      NOT_AVAILABLE,
    );
    assert.deepEqual(
      await createDocumentCollectionServices().members.readDocument(
        db,
        member,
        { ref, documentId: doc.documentId },
      ),
      NOT_AVAILABLE,
    );
  }

  // Edits and membership changes are refused as retired.
  for (const writer of [owner, editor]) {
    assert.deepEqual(
      await createDocumentCollectionServices().writing.applyBatch(db, writer, {
        collectionId: id,
        operationId: op(),
        baseEdition: 1,
        changes: [create('b.md', 'new')],
      }),
      { kind: 'retired' },
    );
  }
  assert.deepEqual(
    await createDocumentCollectionServices().collections.setRole(db, owner, {
      collectionId: id,
      operationId: op(),
      userId: 'someone',
      role: 'reader',
    }),
    { kind: 'retired' },
  );
  assert.deepEqual(
    await createDocumentCollectionServices().collections.revoke(db, owner, {
      collectionId: id,
      operationId: op(),
      userId: reader.userId,
    }),
    { kind: 'retired' },
  );

  // No new adoption, and the catalogue leaves it out.
  for (const actor of [owner, reader]) {
    assert.deepEqual(
      await db.transaction((tx) =>
        adoption.requireAdoptableEdition(tx, actor, ref),
      ),
      NOT_AVAILABLE,
    );
  }
  assert.deepEqual((await catalogue(owner, { scope: 'mine' })).items, []);
  assert.deepEqual((await catalogue(reader, { scope: 'shared' })).items, []);

  assert.deepEqual(await footprint(id), before, 'nothing is deleted');
});

test('DC-16 a document keeps its identity across a rename; a reused path gets a new one; no document crosses collections', async () => {
  const owner = user('owner');
  const id = await newCollection(owner);
  const first = must(
    committed(await commitAs(owner, id, [create('a.md', 'one')])).changed[0],
  );
  committed(
    await commitAs(owner, id, [
      {
        kind: 'remove',
        documentId: first.documentId,
        expectedVersionId: first.versionId,
      },
    ]),
  );
  const second = must(
    committed(await commitAs(owner, id, [create('a.md', 'two')])).changed[0],
  );
  assert.notEqual(second.documentId, first.documentId);
  const renamed = must(
    committed(
      await commitAs(owner, id, [
        {
          kind: 'rename',
          documentId: second.documentId,
          expectedVersionId: second.versionId,
          path: 'b.md',
        },
      ]),
    ).changed[0],
  );
  assert.equal(renamed.documentId, second.documentId);
  assert.notEqual(renamed.versionId, second.versionId);

  // Another collection of the same owner neither reads nor restores the document.
  const other = await newCollection(owner);
  const otherHead = committed(
    await commitAs(owner, other, [create('x.md', 'x')]),
  ).edition;
  assert.deepEqual(
    await createDocumentCollectionServices().members.readDocument(db, owner, {
      ref: { collectionId: other, edition: otherHead },
      documentId: second.documentId,
    }),
    NOT_AVAILABLE,
  );
  assert.equal(
    (
      await commitAs(owner, other, [
        { kind: 'restore', documentId: first.documentId },
      ])
    ).kind,
    'conflict',
  );
  assert.equal(await headOf(owner, other), otherHead);
});

test('DC-19 a body reads back exactly, with its byte order mark, CRLF line ends and final newline', async () => {
  const owner = user('owner');
  const id = await newCollection(owner);
  const body = '﻿first line\r\nsecond 😀 line\r\n\r\n';
  const made = committed(await commitAs(owner, id, [create('crlf.md', body)]));
  const read = await createDocumentCollectionServices().members.readDocument(
    db,
    owner,
    {
      ref: { collectionId: id, edition: made.edition },
      documentId: must(made.changed[0]).documentId,
    },
  );
  assert.ok(read.kind === 'ok');
  assert.equal(read.text, body);
  assert.equal(read.utf8Bytes, Buffer.byteLength(body, 'utf8'));
});

test('DC-24 a change of media type, labels or title alone gives the document a new version', async () => {
  const owner = user('owner');
  const id = await newCollection(owner);
  let current = must(
    committed(
      await commitAs(owner, id, [{ ...create('a.md', 'same'), labels: ['x'] }]),
    ).changed[0],
  );
  const seen = new Set([current.versionId]);
  // Each change alone, with the metadata the new version then carries.
  for (const [change, expected] of [
    [{ mediaType: 'text/plain' }, ['text/plain', ['x'], 'a.md']],
    [{ labels: ['x', 'y'] }, ['text/plain', ['x', 'y'], 'a.md']],
    [{ title: 'Renamed' }, ['text/plain', ['x', 'y'], 'Renamed']],
  ] as const) {
    const next = committed(
      await commitAs(owner, id, [
        {
          kind: 'update',
          documentId: current.documentId,
          expectedVersionId: current.versionId,
          ...change,
        },
      ]),
    );
    current = must(next.changed[0]);
    assert.ok(!seen.has(current.versionId), JSON.stringify(change));
    seen.add(current.versionId);
    const read = await createDocumentCollectionServices().members.readDocument(
      db,
      owner,
      {
        ref: { collectionId: id, edition: next.edition },
        documentId: current.documentId,
      },
    );
    assert.ok(read.kind === 'ok');
    assert.deepEqual(
      [read.versionId, read.mediaType, read.labels, read.title, read.text],
      [current.versionId, ...expected, 'same'],
    );
  }
});

test('DC-42 the history of a document that is not in the collection is not available', async () => {
  const owner = user('owner');
  const home = await newCollection(owner);
  const doc = must(
    committed(await commitAs(owner, home, [create('a.md', 'a')])).changed[0],
  );
  const other = await newCollection(owner);
  const otherHead = committed(
    await commitAs(owner, other, [create('b.md', 'b')]),
  ).edition;
  assert.deepEqual(
    await createDocumentCollectionServices().members.listDocumentHistory(
      db,
      owner,
      {
        collectionId: other,
        documentId: doc.documentId,
      },
    ),
    NOT_AVAILABLE,
  );
  assert.deepEqual(
    await snapshot.reading.readDocumentHistory(
      db,
      { collectionId: other, edition: otherHead },
      doc.documentId,
      { authorize: allow },
    ),
    NOT_AVAILABLE,
  );
});

test('DC-48 DC-88 the catalogue lists active ordinary collections as mine or shared, filtered, ordered by title, a page at a time', async () => {
  const me = user('me');
  const other = user('other');
  const alpha = await newCollection(me, 'Alpha');
  const bravo = await newCollection(me, 'Bravo');
  await retire(me, await newCollection(me, 'Charlie'));
  const delta = await newCollection(other, 'Delta');
  const echo = await newCollection(other, 'Echo');
  await newCollection(other, 'Foxtrot');
  await grant(other, delta, me, 'reader');
  await grant(other, echo, me, 'editor');
  // The catalogue shows the current edition and its title.
  committed(
    await commitAs(me, alpha, [create('a.md', 'a')], { title: 'Alpha two' }),
  );

  assert.deepEqual((await catalogue(me, { scope: 'mine' })).items, [
    { collectionId: alpha, edition: 1, title: 'Alpha two' },
    { collectionId: bravo, edition: 0, title: 'Bravo' },
  ]);
  assert.deepEqual(
    (await catalogue(me, { scope: 'shared' })).items.map((i) => i.collectionId),
    [delta, echo],
  );
  assert.deepEqual(
    (await catalogue(me, { scope: 'mine', q: 'rav' })).items.map(
      (i) => i.collectionId,
    ),
    [bravo],
  );

  const first = await catalogue(me, { scope: 'mine', limit: 1 });
  assert.deepEqual(
    first.items.map((i) => i.collectionId),
    [alpha],
  );
  assert.ok(first.nextCursor !== undefined);
  const second = await catalogue(me, {
    scope: 'mine',
    limit: 1,
    cursor: first.nextCursor,
  });
  assert.deepEqual(
    second.items.map((i) => i.collectionId),
    [bravo],
  );
  assert.equal(second.nextCursor, undefined);

  // A continuation is bound to the actor, scope and filter.
  const invalidCursor = { kind: 'invalid-cursor' };
  for (const [actor, options] of [
    [other, { scope: 'mine', cursor: first.nextCursor }],
    [me, { scope: 'shared', cursor: first.nextCursor }],
    [me, { scope: 'mine', q: 'a', cursor: first.nextCursor }],
    [me, { scope: 'mine', cursor: 'not-a-cursor' }],
  ] as const) {
    assert.deepEqual(
      await createDocumentCollectionServices().collections.list(
        db,
        actor,
        options,
      ),
      invalidCursor,
    );
  }
  assert.equal(
    (
      await createDocumentCollectionServices().collections.list(db, me, {
        scope: 'mine',
        q: 'a\0',
      })
    ).kind,
    'invalid-query',
  );
  // DC-88: the filter is at most 200 UTF-16 units.
  assert.equal(
    (
      await createDocumentCollectionServices().collections.list(db, me, {
        scope: 'mine',
        q: 'q'.repeat(200),
      })
    ).kind,
    'ok',
  );
  assert.equal(
    (
      await createDocumentCollectionServices().collections.list(db, me, {
        scope: 'mine',
        q: 'q'.repeat(201),
      })
    ).kind,
    'invalid-query',
  );
});

test('DC-79 a committed adoption keeps reading its exact edition after a later edit, revocation and retirement', async () => {
  const owner = user('owner');
  const reader = user('reader');
  const id = await newCollection(owner);
  await grant(owner, id, reader, 'reader');
  const doc = must(
    committed(await commitAs(owner, id, [create('a.md', 'v1')])).changed[0],
  );
  const pin = { collectionId: id, edition: 1 };
  committed(
    await createDocumentCollectionServices().writing.editDocument(db, owner, {
      collectionId: id,
      operationId: op(),
      documentId: doc.documentId,
      expectedVersionId: doc.versionId,
      body: 'v2',
    }),
  );

  // Admission returns the named edition, never the newer one. A revocation that starts
  // while the admission is open waits for the consumer's commit.
  let revocation: Promise<GrantResult> | undefined;
  const admitted = await db.transaction(async (tx) => {
    const result = await adoption.requireAdoptableEdition(tx, reader, pin);
    revocation = createDocumentCollectionServices().collections.revoke(
      db,
      owner,
      {
        collectionId: id,
        operationId: op(),
        userId: reader.userId,
      },
    );
    assert.equal(await stillPending(revocation), true);
    return result;
  });
  assert.ok(admitted.kind === 'ok');
  assert.deepEqual(admitted.pin, pin);
  assert.equal((await must(revocation)).kind, 'grant-revoked');
  await retire(owner, id);

  // The consumer's own authorization still reads the adopted edition exactly.
  const read = await db.transaction((tx) =>
    snapshot.reading.readDocumentAt(tx, {
      ref: pin,
      documentId: doc.documentId,
      authorize: allow,
    }),
  );
  assert.ok(read.kind === 'ok' && read.text === 'v1');
  const listed = await db.transaction((tx) =>
    snapshot.reading.listDocumentsAt(tx, { ref: pin, authorize: allow }),
  );
  assert.ok(listed.kind === 'ok');
  assert.deepEqual(
    listed.documents.map((d) => d.versionId),
    [doc.versionId],
  );
  // A new admission after the revocation is refused.
  assert.deepEqual(
    await db.transaction((tx) =>
      adoption.requireAdoptableEdition(tx, reader, pin),
    ),
    NOT_AVAILABLE,
  );
});

test('DC-40 DC-41 DC-45 DC-87 DC-92 pages hold at most 100 items with a bound continuation; an open range runs to the end, a preview stops at 32 Ki units', async () => {
  const pageSize = 100;
  const windowUnits = 32 * 1024; // MAX_WINDOW_UNITS
  const owner = user('owner');
  const id = await newCollection(owner);
  const names = Array.from(
    { length: pageSize + 1 },
    (_, i) => `d${String(i).padStart(3, '0')}.md`,
  );
  const long = `${'a'.repeat(windowUnits - 1)}😀${'b'.repeat(10)}`;
  const made = committed(
    await commitAs(owner, id, [
      ...names.map((name) => create(name, name)),
      create('long.md', long),
    ]),
  );
  const ref = { collectionId: id, edition: made.edition };

  // Documents: a bounded page, then the remainder after the last path.
  const page = await createDocumentCollectionServices().members.listDocuments(
    db,
    owner,
    { ref, limit: 500 },
  );
  assert.ok(page.kind === 'ok');
  assert.equal(page.documents.length, pageSize);
  assert.equal(page.nextAfterPath, names[pageSize - 1]);
  const rest = await createDocumentCollectionServices().members.listDocuments(
    db,
    owner,
    {
      ref,
      afterPath: must(names[pageSize - 1]),
    },
  );
  assert.ok(rest.kind === 'ok');
  assert.deepEqual(
    rest.documents.map((d) => d.path),
    [names[pageSize], 'long.md'],
  );

  // The cursor form of the same listing is bound to its edition.
  const preview =
    await createDocumentCollectionServices().members.previewDocuments(
      db,
      owner,
      { ref, limit: 500 },
    );
  assert.ok(preview.kind === 'ok' && preview.nextCursor !== undefined);
  assert.equal(preview.items.length, pageSize);
  for (const cursor of ['not-a-cursor', preview.nextCursor]) {
    assert.deepEqual(
      await createDocumentCollectionServices().members.previewDocuments(
        db,
        owner,
        {
          ref:
            cursor === 'not-a-cursor' ? ref : { collectionId: id, edition: 0 },
          cursor,
        },
      ),
      { kind: 'invalid-cursor' },
    );
  }

  // Edition changes: a bounded page.
  const changes = await db.transaction((tx) =>
    snapshot.reading.readEditionChanges(tx, ref, { limit: 500 }),
  );
  assert.ok(changes.kind === 'ok');
  assert.equal(changes.changes.length, pageSize);

  // DC-41: a range without an end runs to the end of the document.
  const longDoc = must(made.changed.find((c) => c.path === 'long.md'));
  const tail = await createDocumentCollectionServices().members.readDocument(
    db,
    owner,
    {
      ref,
      documentId: longDoc.documentId,
      range: { start: windowUnits - 1 },
    },
  );
  assert.ok(tail.kind === 'ok');
  assert.equal(tail.text, long.slice(windowUnits - 1));

  // DC-92: a preview without an end stops on a character boundary and says where to continue.
  const window =
    await createDocumentCollectionServices().members.previewDocument(
      db,
      owner,
      {
        ref,
        documentId: longDoc.documentId,
      },
    );
  assert.ok(window.kind === 'ok');
  assert.deepEqual(
    [window.text.length, window.nextStart, window.edition, window.versionId],
    [windowUnits - 1, windowUnits - 1, ref.edition, longDoc.versionId],
  );
  assert.deepEqual(
    await createDocumentCollectionServices().members.previewDocument(
      db,
      owner,
      {
        ref,
        documentId: longDoc.documentId,
        start: 0,
        end: windowUnits + 1,
      },
    ),
    { kind: 'invalid-range' },
  );

  // History: a bounded page of one document's versions.
  let current = must(made.changed.find((c) => c.path === names[0]));
  for (let i = 0; i < pageSize; i += 1) {
    current = must(
      committed(
        await createDocumentCollectionServices().writing.editDocument(
          db,
          owner,
          {
            collectionId: id,
            operationId: op(),
            documentId: current.documentId,
            expectedVersionId: current.versionId,
            body: `edit ${String(i)}`,
          },
        ),
      ).changed[0],
    );
  }
  const history =
    await createDocumentCollectionServices().members.listDocumentHistory(
      db,
      owner,
      {
        collectionId: id,
        documentId: current.documentId,
        limit: 500,
      },
    );
  assert.ok(history.kind === 'ok');
  assert.equal(history.versions.length, pageSize);
  assert.ok(history.nextBeforeEdition !== undefined);

  // Catalogue: a bounded page.
  const collector = user('collector');
  for (let i = 0; i <= pageSize; i += 1) {
    await newCollection(collector, `C${String(i).padStart(3, '0')}`);
  }
  const listed = await catalogue(collector, { scope: 'mine', limit: 500 });
  assert.equal(listed.items.length, pageSize);
  assert.ok(listed.nextCursor !== undefined);
});

/**
 * Copies one row of `table` matching `where` (stored ids only) with `patch` applied, as a superuser
 * that bypasses every grant; the copy must still be refused by a key that includes the collection.
 */
async function refusedAcrossCollections(
  table: string,
  where: string,
  patch: Record<string, unknown>,
  constraint: RegExp,
): Promise<void> {
  const client = new Client({ connectionString: must(fx).superUrl });
  await client.connect();
  try {
    const found = await client.query(`SELECT 1 FROM ${table} WHERE ${where}`);
    assert.ok(found.rowCount, `no ${table} row to copy`);
    await assert.rejects(
      client.query(
        `INSERT INTO ${table} SELECT (jsonb_populate_record(NULL::${table}, to_jsonb(t) || $1::jsonb)).* FROM ${table} t WHERE ${where} LIMIT 1`,
        [JSON.stringify(patch)],
      ),
      (error: unknown) => {
        assert.equal(
          Reflect.get(Object(error), 'code'),
          '23503',
          String(error),
        );
        assert.match(
          String(Reflect.get(Object(error), 'constraint')),
          constraint,
        );
        return true;
      },
    );
  } finally {
    await client.end();
  }
}

test('DC-67 DC-69 a document version, search text or search chunk naming a body of another collection is refused by the database', async () => {
  const owner = user('scope');
  const a = await newCollection(owner, 'A');
  const b = await newCollection(owner, 'B');
  committed(await commitAs(owner, a, [create('a.md', 'alpha body')]));
  const second = committed(
    await commitAs(owner, a, [create('a2.md', 'second body')]),
  );
  committed(await commitAs(owner, b, [create('b.md', 'beta body')]));
  const [theirs] = (
    await db.execute<{ body_text_id: string }>(
      sql`SELECT body_text_id FROM collection_document_version WHERE collection_id = ${b}`,
    )
  ).rows;
  const text = must(theirs).body_text_id;
  await refusedAcrossCollections(
    'collection_document_version',
    `collection_id = '${a}'`,
    {
      document_id: must(second.changed[0]).documentId,
      from_edition: 1,
      to_edition: 2,
      version_id: randomUUID(),
      path: 'copy.md',
      body_text_id: text,
    },
    /body_text_id/,
  );
  await refusedAcrossCollections(
    'collection_search_text',
    `collection_id = '${a}'`,
    { text_id: text },
    /text_id/,
  );
  await refusedAcrossCollections(
    'collection_search_chunk',
    `collection_id = '${a}'`,
    { text_id: text },
    /text_id/,
  );
});
