// Specification tests of consumer-authorized exact reads and body integrity (DC-n titles).
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { Client } from 'pg';
import { CorruptContentError, digestOf } from '@offscreen/text-versioning';
import type { Db } from '@offscreen/db';
import {
  commitManagedEdition,
  createManagedCollection,
  documentHistory,
  getManagedEdition,
  listDocuments,
  listDocumentsAt,
  listDocumentsByPathAt,
  prepareManagedEdition,
  readDocument,
  readDocumentAt,
} from '../../src/index.js';
import { provision, type CollectionsFixture } from '../fixtures/postgres.js';
import {
  alice,
  commit,
  create,
  newCollection,
  refOf,
} from '../fixtures/search.js';
import { must } from '../fixtures/must.js';

let fx: CollectionsFixture | undefined;
let db: Db;
const provisioned = provision();
after(async () => {
  await fx?.cleanup();
});
async function main(): Promise<Db> {
  fx = await provisioned;
  db = fx.runtime;
  return db;
}
const allow = (): Promise<void> => Promise.resolve();
const manager = { scopeId: 'story-1', actorId: 'play' };

async function managed(files: Record<string, string>) {
  const created = await db.transaction((tx) =>
    createManagedCollection(tx, manager, {
      operationId: randomUUID(),
      title: 'M',
    }),
  );
  assert.ok(created.kind === 'created');
  const prepared = prepareManagedEdition(manager, {
    collectionId: created.collectionId,
    operationId: randomUUID(),
    baseEdition: 0,
    changes: Object.entries(files).map(([p, b]) => create(p, b)),
  });
  assert.ok(prepared.kind === 'ok');
  const done = await db.transaction((tx) =>
    commitManagedEdition(tx, manager, prepared.prepared),
  );
  assert.ok(done.kind === 'committed');
  return { id: created.collectionId, edition: done.edition };
}

test('DC-47 a consumer listing gives each text digest; the listing for members does not', async () => {
  await main();
  const { id, edition } = await managed({ 'a.md': 'alpha', 'b.md': 'beta' });
  const page = await db.transaction((tx) =>
    listDocumentsAt(tx, { ref: refOf(id, edition), authorize: allow }),
  );
  assert.ok(page.kind === 'ok');
  assert.partialDeepStrictEqual(page.documents, [
    { path: 'a.md', digest: digestOf('alpha') },
    { path: 'b.md', digest: digestOf('beta') },
  ]);

  const own = await newCollection(db);
  await commit(db, own, [create('a.md', 'alpha')]);
  const members = await listDocuments(db, alice, { ref: refOf(own, 1) });
  assert.ok(members.kind === 'ok');
  assert.equal(members.documents.length, 1);
  assert.ok(!('digest' in must(members.documents[0])));
});

test('DC-35 DC-47 a consumer reads a managed edition exactly; the ordinary reads refuse it', async () => {
  await main();
  const { id, edition } = await managed({ 'a.md': 'alpha' });
  const ref = refOf(id, edition);
  const page = await db.transaction((tx) =>
    listDocumentsAt(tx, { ref, authorize: allow }),
  );
  assert.ok(page.kind === 'ok');
  const doc = must(page.documents[0]);
  const read = await db.transaction((tx) =>
    readDocumentAt(tx, { ref, documentId: doc.documentId, authorize: allow }),
  );
  assert.ok(read.kind === 'ok');
  assert.equal(read.text, 'alpha');
  assert.deepEqual(await listDocuments(db, alice, { ref }), {
    kind: 'not-available',
  });
  assert.deepEqual(
    await readDocument(db, alice, { ref, documentId: doc.documentId }),
    { kind: 'not-available' },
  );
});

test('DC-39 a version not live at the named edition is not available, with no fallback to another edition', async () => {
  await main();
  const id = await newCollection(db);
  const first = await commit(db, id, [create('a.md', 'one')]);
  const { documentId, versionId } = must(first.changed[0]);
  const second = await commit(db, id, [
    { kind: 'update', documentId, expectedVersionId: versionId, body: 'two' },
  ]);
  const exact = (edition: number, version?: string) =>
    db.transaction((tx) =>
      readDocumentAt(tx, {
        ref: refOf(id, edition),
        documentId,
        ...(version === undefined ? {} : { versionId: version }),
        authorize: allow,
      }),
    );
  const old = await exact(first.edition, versionId);
  assert.ok(old.kind === 'ok');
  assert.equal(old.text, 'one');
  assert.deepEqual(await exact(second.edition, versionId), {
    kind: 'not-available',
  });
  const created = await commit(db, id, [create('b.md', 'late')]);
  const lateId = must(created.changed[0]).documentId;
  assert.deepEqual(
    await db.transaction((tx) =>
      readDocumentAt(tx, {
        ref: refOf(id, second.edition),
        documentId: lateId,
        authorize: allow,
      }),
    ),
    { kind: 'not-available' },
  );
});

/** Overwrites stored rows of one collection as the fixture superuser. */
async function tamper(statements: [string, unknown[]][]): Promise<void> {
  const admin = new Client({ connectionString: must(fx).superUrl });
  await admin.connect();
  try {
    for (const [text, values] of statements) {
      await admin.query(text, values);
    }
  } finally {
    await admin.end();
  }
}

const readExact = (ref: ReturnType<typeof refOf>, documentId: string) =>
  db.transaction((tx) =>
    readDocumentAt(tx, { ref, documentId, authorize: allow }),
  );

test('DC-76 a corrupt body fails the read with an integrity error, never not-available', async () => {
  await main();
  const id = await newCollection(db);
  const { changed, edition } = await commit(db, id, [
    create('c.md', 'x'.repeat(2000)),
  ]);
  await tamper([
    // Only a superuser with the store's guard triggers off can damage a stored frame.
    ['set session_replication_role = replica', []],
    [
      "update stored_text set payload = '\\x00'::bytea where scope_id = $1",
      [id],
    ],
    ['set session_replication_role = origin', []],
    // Without its derived copy, the read must decode the corrupt committed body.
    ['delete from collection_search_text where collection_id = $1', [id]],
  ]);
  await assert.rejects(
    readExact(refOf(id, edition), must(changed[0]).documentId),
    CorruptContentError,
  );
});

test('DC-67 DC-76 a read returns the verified committed body, never the derived search text', async () => {
  await main();
  const id = await newCollection(db);
  const { changed, edition } = await commit(db, id, [
    create('d.md', 'committed text'),
  ]);
  await tamper([
    [
      "update collection_search_text set text = 'substituted!!!' where collection_id = $1",
      [id],
    ],
  ]);
  const read = await readExact(refOf(id, edition), must(changed[0]).documentId);
  assert.ok(read.kind === 'ok');
  assert.equal(read.text, 'committed text');
});

test('DC-98 a trusted consumer reads a managed current edition in its transaction; another scope, an ordinary collection and a missing one are not available', async () => {
  await main();
  const { id, edition } = await managed({ 'a.md': 'alpha' });
  const head = await db.transaction((tx) => getManagedEdition(tx, manager, id));
  assert.ok(head.kind === 'ok');
  assert.equal(head.edition, edition);
  assert.equal(head.title, 'M');
  const refused = { kind: 'not-available' };
  assert.deepEqual(
    await db.transaction((tx) =>
      getManagedEdition(tx, { scopeId: 'story-2', actorId: 'play' }, id),
    ),
    refused,
  );
  assert.deepEqual(
    await db.transaction(async (tx) =>
      getManagedEdition(tx, manager, await newCollection(db)),
    ),
    refused,
  );
  assert.deepEqual(
    await db.transaction((tx) => getManagedEdition(tx, manager, randomUUID())),
    refused,
  );
});

test('DC-99 history runs in the caller transaction and carries document and version ids', async () => {
  await main();
  const id = await newCollection(db);
  const first = await commit(db, id, [create('a.md', 'one')]);
  const { documentId, versionId } = must(first.changed[0]);
  const second = await commit(db, id, [
    { kind: 'update', documentId, expectedVersionId: versionId, body: 'two' },
  ]);
  const history = await db.transaction((tx) =>
    documentHistory(tx, refOf(id, second.edition), documentId, {
      authorize: allow,
    }),
  );
  assert.ok(history.kind === 'ok');
  assert.equal(history.versions.length, 2);
  for (const version of history.versions) {
    assert.equal(version.documentId, documentId);
  }
  assert.equal(must(history.versions[1]).versionId, versionId);
});

test('DC-100 DC-88 listing excludes a set before paging and refuses an oversize or malformed set', async () => {
  await main();
  const id = await newCollection(db);
  const done = await commit(
    db,
    id,
    ['a', 'b', 'c', 'd'].map((n) => create(`${n}.md`, n)),
  );
  const ref = refOf(id, done.edition);
  const idOf = (path: string) =>
    must(done.changed.find((c) => c.path === path)).documentId;
  const list = (
    masked: ReadonlySet<string>,
    afterPath?: string,
    limit?: number,
  ) =>
    db.transaction((tx) =>
      listDocumentsAt(tx, {
        ref,
        authorize: allow,
        maskedDocumentIds: masked,
        ...(afterPath === undefined ? {} : { afterPath }),
        ...(limit === undefined ? {} : { limit }),
      }),
    );
  const pathsOf = (page: Awaited<ReturnType<typeof list>>) => {
    assert.ok(page.kind === 'ok', JSON.stringify(page));
    return page.documents.map((d) => d.path);
  };
  // Excluded documents do not count toward the page and never end it.
  const masked = new Set([idOf('b.md').toUpperCase(), idOf('c.md')]);
  const first = await list(masked, undefined, 2);
  assert.deepEqual(pathsOf(first), ['a.md', 'd.md']);
  assert.ok(first.kind === 'ok' && first.nextAfterPath === undefined);
  const short = await list(new Set([idOf('b.md')]), undefined, 2);
  assert.deepEqual(pathsOf(short), ['a.md', 'c.md']);
  assert.ok(short.kind === 'ok' && short.nextAfterPath === 'c.md');
  assert.deepEqual(pathsOf(await list(new Set([idOf('b.md')]), 'c.md')), [
    'd.md',
  ]);
  assert.deepEqual(
    pathsOf(
      await db.transaction((tx) =>
        listDocumentsAt(tx, { ref, authorize: allow }),
      ),
    ),
    ['a.md', 'b.md', 'c.md', 'd.md'],
  );
  const many = new Set(Array.from({ length: 5001 }, () => randomUUID()));
  assert.deepEqual(await list(many), {
    kind: 'invalid-query',
    reason: 'too-many-masked',
  });
  assert.deepEqual(await list(new Set(['not-a-uuid'])), {
    kind: 'invalid-query',
    reason: 'invalid-masked-id',
  });
});

test('DC-102 listing narrows to a path prefix or one exact path before paging', async () => {
  await main();
  const id = await newCollection(db);
  const done = await commit(
    db,
    id,
    ['world/a.md', 'world/b.md', 'world/c.md', 'plans/p.md'].map((p) =>
      create(p, p),
    ),
  );
  const ref = refOf(id, done.edition);
  const list = async (
    narrow: { path?: string; pathPrefix?: string },
    limit?: number,
  ) => {
    const page = await db.transaction((tx) =>
      listDocumentsByPathAt(tx, {
        ref,
        authorize: allow,
        ...narrow,
        ...(limit === undefined ? {} : { limit }),
      }),
    );
    assert.ok(page.kind === 'ok', JSON.stringify(page));
    return page;
  };
  const first = await list({ pathPrefix: 'world/' }, 2);
  assert.deepEqual(
    first.documents.map((d) => d.path),
    ['world/a.md', 'world/b.md'],
  );
  assert.equal(first.nextAfterPath, 'world/b.md');
  assert.deepEqual(
    (await list({ path: 'plans/p.md' })).documents.map((d) => d.path),
    ['plans/p.md'],
  );
  assert.deepEqual((await list({ path: 'plans/none.md' })).documents, []);
  assert.deepEqual((await list({ pathPrefix: 'wor%' })).documents, []);
});
