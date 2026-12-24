// Edits of ordinary collections: what a batch commits, what a refused one leaves, races, and what the
// database itself refuses. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'vitest';
import { sql } from 'drizzle-orm';
import {
  alice,
  attempt,
  change,
  commit,
  committed,
  create,
  newCollection,
  NOT_AVAILABLE,
  refOf,
  remove,
  services,
  textAt,
  useDatabase,
} from '../fixtures/collections.js';
import { inLineForRoot } from '../fixtures/in-line.js';
import { must } from '../fixtures/must.js';
import { sqlErrorCode } from '../fixtures/sql-error.js';

const store = useDatabase();

const pathsAt = async (collectionId: string, edition: number) => {
  const page = await services.members.listDocuments(store.db, alice, {
    ref: refOf(collectionId, edition),
  });
  assert.ok(page.kind === 'ok', JSON.stringify(page));
  return new Map(page.documents.map((d) => [d.path, d.documentId]));
};

/** Every row an edit of the collection writes, by table. */
const footprint = async (id: string) =>
  must(
    (
      await store.rows(sql`select
        (select count(*) from collection_edition where collection_id = ${id}) editions,
        (select count(*) from collection_operation where collection_id = ${id}) receipts,
        (select count(*) from collection_document_version where collection_id = ${id}) versions,
        (select count(*) from stored_text where scope_id = ${id}) bodies,
        (select count(*) from collection_search_text where collection_id = ${id}) texts,
        (select count(*) from collection_search_chunk where collection_id = ${id}) chunks`)
    )[0],
  );

test('DC-18 DC-20 DC-69 one batch swaps the paths of two documents', async () => {
  const id = await newCollection(store.db);
  const made = await commit(store.db, id, [
    create('a.md', 'one'),
    create('b.md', 'two'),
  ]);
  const [a, b] = [made.at('a.md'), made.at('b.md')];
  const swapped = await commit(store.db, id, [
    change(a, { path: 'b.md' }),
    change(b, { path: 'a.md' }),
  ]);
  assert.deepEqual(
    await pathsAt(id, swapped.edition),
    new Map([
      ['a.md', b.documentId],
      ['b.md', a.documentId],
    ]),
  );
});

test('DC-20 DC-67 a batch refused for one of its changes leaves no edition, text or search row', async () => {
  const id = await newCollection(store.db);
  await commit(store.db, id, [create('a.md', 'one')]);
  const before = await footprint(id);
  const refused = await attempt(store.db, id, [
    create('b.md', 'two'),
    remove({ documentId: randomUUID(), versionId: randomUUID() }),
  ]);
  assert.equal(refused.kind, 'conflict');
  assert.deepEqual(await footprint(id), before);
});

test('DC-25 DC-26 a removed document stays in the earlier edition and is restored as a new version of itself', async () => {
  const id = await newCollection(store.db);
  const made = await commit(store.db, id, [create('a.md', 'one')]);
  const a = made.at('a.md');
  const removed = await commit(store.db, id, [remove(a)]);
  assert.deepEqual(removed.removed, [a.documentId]);
  assert.deepEqual(await pathsAt(id, removed.edition), new Map());
  assert.equal(
    await textAt(store.db, refOf(id, made.edition), a.documentId),
    'one',
  );

  const restored = await commit(store.db, id, [
    { kind: 'restore', documentId: a.documentId, path: 'back.md' },
  ]);
  const back = restored.at('back.md');
  assert.equal(back.documentId, a.documentId);
  assert.notEqual(back.versionId, a.versionId);
  assert.equal(
    await textAt(store.db, refOf(id, restored.edition), a.documentId),
    'one',
  );
});

test('DC-16 a renamed document keeps its identity, and the path it left gives a new document a new one', async () => {
  const id = await newCollection(store.db);
  const first = (await commit(store.db, id, [create('a.md', 'one')])).at(
    'a.md',
  );
  const renamed = (
    await commit(store.db, id, [change(first, { path: 'b.md' })])
  ).at('b.md');
  assert.equal(renamed.documentId, first.documentId);
  const second = (await commit(store.db, id, [create('a.md', 'two')])).at(
    'a.md',
  );
  assert.notEqual(second.documentId, first.documentId);
});

test('DC-16 a document is neither read nor restored through another collection of its owner', async () => {
  const [id, other] = [
    await newCollection(store.db),
    await newCollection(store.db),
  ];
  const doc = (await commit(store.db, id, [create('a.md', 'one')])).at('a.md');
  await commit(store.db, id, [remove(doc)]);
  await commit(store.db, other, [create('x.md', 'x')]);
  assert.deepEqual(
    await services.members.readDocument(store.db, alice, {
      ref: refOf(other, 1),
      documentId: doc.documentId,
    }),
    NOT_AVAILABLE,
  );
  const restored = await attempt(store.db, other, [
    { kind: 'restore', documentId: doc.documentId },
  ]);
  assert.equal(restored.kind, 'conflict');
});

test('DC-19 a body reads back exactly, with its byte order mark, CRLF line ends and final newline', async () => {
  const id = await newCollection(store.db);
  const body = '\uFEFFfirst line\r\nsecond 😀 line\r\n\r\n';
  const made = await commit(store.db, id, [create('crlf.md', body)]);
  assert.equal(
    await textAt(
      store.db,
      refOf(id, made.edition),
      made.at('crlf.md').documentId,
    ),
    body,
  );
});

test('DC-30 DC-80 a repeated operation returns the stored edition', async () => {
  const id = await newCollection(store.db);
  const input = {
    collectionId: id,
    operationId: randomUUID(),
    baseEdition: 0,
    changes: [create('r.md', 'replay')],
  };
  const send = () => services.writing.applyBatch(store.db, alice, input);
  const first = await send();
  assert.ok(first.kind === 'committed');
  assert.deepEqual(await send(), { ...first, replayed: true });
  assert.equal(
    await store.count(sql`collection_edition where collection_id = ${id}`),
    2, // genesis and the one edit
  );
});

const edit =
  (
    collectionId: string,
    { documentId, versionId }: { documentId: string; versionId: string },
    body: string,
  ) =>
  () =>
    services.writing.editDocument(store.db, alice, {
      collectionId,
      operationId: randomUUID(),
      documentId,
      expectedVersionId: versionId,
      body,
    });

test('DC-21 DC-75 of two edits of one version at once, the first commits and the second conflicts', async () => {
  const id = await newCollection(store.db);
  const x = (await commit(store.db, id, [create('x.md', 'x0')])).at('x.md');
  const [first, second] = await inLineForRoot(
    store.fx,
    id,
    edit(id, x, 'x1'),
    edit(id, x, 'x2'),
  );
  assert.deepEqual(second, {
    kind: 'conflict',
    reason: 'version',
    documentId: x.documentId,
  });
  assert.equal(
    await textAt(store.db, refOf(id, committed(first).edition), x.documentId),
    'x1',
  );
});

test('DC-23 DC-67 DC-75 two documents given one new body at once both commit, and the body is stored once', async () => {
  const id = await newCollection(store.db);
  const made = await commit(store.db, id, [
    create('x.md', 'x0'),
    create('y.md', 'y0'),
  ]);
  const [x, y] = [made.at('x.md'), made.at('y.md')];
  const [first, second] = await inLineForRoot(
    store.fx,
    id,
    edit(id, x, 'the same new body'),
    edit(id, y, 'the same new body'),
  );
  committed(first);
  const last = refOf(id, committed(second).edition);
  assert.equal(last.edition, 3);
  for (const { documentId } of [x, y]) {
    assert.equal(await textAt(store.db, last, documentId), 'the same new body');
  }
  assert.equal(
    await store.count(sql`stored_text where scope_id = ${id}`),
    3, // x0, y0 and the shared one
  );
});

// ---------------------------------------------------------------- what the database refuses

test('DC-68 the application runtime cannot rewrite or delete committed rows', async () => {
  const id = await newCollection(store.db);
  await commit(store.db, id, [create('i.md', 'immutable')]);
  for (const statement of [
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
    sql`update collection_document_version set path = 'z'`,
    sql`update collection_document_version set body_text_id = body_text_id`,
    sql`delete from collection_document_version`,
    sql`delete from document_collection`,
  ]) {
    await assert.rejects(
      store.db.execute(statement),
      (error) => sqlErrorCode(error) === '42501',
    );
  }
});

test.each([
  ['collection_document_version', 'body_text_id'],
  ['collection_search_text', 'text_id'],
  ['collection_search_chunk', 'text_id'],
])(
  'DC-67 DC-69 a row of %s cannot name a body of another collection',
  async (table, column) => {
    const [a, b] = [
      await newCollection(store.db),
      await newCollection(store.db),
    ];
    await commit(store.db, a, [create('a.md', 'alpha body')]);
    const made = await commit(store.db, a, [create('a2.md', 'second body')]);
    await commit(store.db, b, [create('b.md', 'beta body')]);
    const [theirs] = await store.rows<{ body_text_id: string }>(
      sql`select body_text_id from collection_document_version where collection_id = ${b}`,
    );
    // The first document's row, copied by a superuser that bypasses every grant, for a time the
    // second document was not yet there.
    const patch = {
      [column]: must(theirs).body_text_id,
      ...(table === 'collection_document_version'
        ? {
            document_id: made.at('a2.md').documentId,
            from_edition: 1,
            to_edition: 2,
            version_id: randomUUID(),
            path: 'copy.md',
          }
        : {}),
    };
    await assert.rejects(
      store.fx.admin.query(
        `insert into ${table} select (jsonb_populate_record(t, $1)).* from ${table} t where collection_id = $2 limit 1`,
        [JSON.stringify(patch), a],
      ),
      (error: unknown) =>
        sqlErrorCode(error) === '23503' &&
        String(Reflect.get(Object(error), 'constraint')).includes(column),
    );
  },
);
