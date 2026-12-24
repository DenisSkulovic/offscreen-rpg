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
