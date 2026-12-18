// Specification tests of consumer-authorized exact reads and body integrity (DC-n titles).
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { Client } from 'pg';
import { CorruptContentError } from '@offscreen/text-versioning';
import type { Db } from '@offscreen/db';
import {
  commitManagedEdition,
  createManagedCollection,
  listDocuments,
  listDocumentsAt,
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
    [
      "update collection_content set payload = '\\x00'::bytea where collection_id = $1",
      [id],
    ],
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
