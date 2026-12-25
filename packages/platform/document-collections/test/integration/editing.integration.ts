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
import type { EditResult } from '../../src/index.js';
import { inLineForRoot } from '../fixtures/in-line.js';
import { must } from '../fixtures/must.js';
import { sqlErrorCode } from '../fixtures/sql-error.js';

const store = useDatabase();

async function pathsAt(
  collectionId: string,
  edition: number,
): Promise<Map<string, string>> {
  const page = await services.members.listDocuments(store.db, alice, {
    ref: refOf(collectionId, edition),
  });
  assert.ok(page.kind === 'ok', JSON.stringify(page));
  return new Map(page.documents.map((d) => [d.path, d.documentId]));
}

/** Every row an edit of the collection writes, by table. */
async function footprint(id: string): Promise<Record<string, unknown>> {
  return must(
    (
      await store.rows(sql`
  SELECT
    (
      SELECT
        count(*)
      FROM
        collection_edition
      WHERE
        collection_id = ${id}
    ) AS editions,
    (
      SELECT
        count(*)
      FROM
        collection_operation
      WHERE
        collection_id = ${id}
    ) AS receipts,
    (
      SELECT
        count(*)
      FROM
        collection_document_version
      WHERE
        collection_id = ${id}
    ) AS versions,
    (
      SELECT
        count(*)
      FROM
        stored_text
      WHERE
        scope_id = ${id}
    ) AS bodies,
    (
      SELECT
        count(*)
      FROM
        collection_search_text
      WHERE
        collection_id = ${id}
    ) AS texts,
    (
      SELECT
        count(*)
      FROM
        collection_search_chunk
      WHERE
        collection_id = ${id}
    ) AS chunks
`)
    )[0],
  );
}

function edit(
  collectionId: string,
  { documentId, versionId }: { documentId: string; versionId: string },
  body: string,
): () => Promise<EditResult> {
  return () =>
    services.writing.editDocument(store.db, alice, {
      collectionId,
      operationId: randomUUID(),
      documentId,
      expectedVersionId: versionId,
      body,
    });
}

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
    await store.count(sql`collection_edition WHERE collection_id = ${id}`),
    2, // genesis and the one edit
  );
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
    await store.count(sql`stored_text WHERE scope_id = ${id}`),
    3, // x0, y0 and the shared one
  );
});

// ---------------------------------------------------------------- what the database refuses

test('DC-68 DC-154 the application runtime cannot rewrite or delete committed rows', async () => {
  const id = await newCollection(store.db);
  await commit(store.db, id, [create('i.md', 'immutable')]);
  for (const statement of [
    sql`
UPDATE stored_text
SET
  digest = 'x'
`,
    sql`
DELETE FROM stored_text
`,
    sql`
UPDATE collection_indexed_edition
SET
  mode = 'on-demand'
`,
    sql`
DELETE FROM collection_indexed_edition
`,
    sql`
UPDATE collection_search_text
SET
  text = 'x'
`,
    sql`
UPDATE collection_search_chunk
SET
  start_cp = 1
`,
    sql`
UPDATE collection_edition
SET
  title = 'x'
`,
    sql`
DELETE FROM collection_edition
`,
    sql`
UPDATE collection_operation
SET
  digest = 'x'
`,
    sql`
DELETE FROM collection_operation
`,
    sql`
UPDATE collection_document_version
SET
  path = 'z'
`,
    sql`
UPDATE collection_document_version
SET
  body_text_id = body_text_id
`,
    sql`
DELETE FROM collection_document_version
`,
    sql`
DELETE FROM document_collection
`,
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
      sql`
SELECT
  body_text_id
FROM
  collection_document_version
WHERE
  collection_id = ${b}
`,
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
        `
INSERT INTO ${table} SELECT (jsonb_populate_record(t, $1)).* FROM ${table} t WHERE collection_id = $2 LIMIT 1
`,
        [JSON.stringify(patch), a],
      ),
      (error: unknown) =>
        sqlErrorCode(error) === '23503' &&
        String(Reflect.get(Object(error), 'constraint')).includes(column),
    );
  },
);
