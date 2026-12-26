// Reads of an exact edition: listings, history, changes, metadata, and the integrity of the stored
// bodies behind them. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { sql } from 'drizzle-orm';
import {
  calculateDigest,
  CorruptContentError,
} from '@offscreen/text-versioning';
import {
  allow,
  change,
  commit,
  create,
  newCollection,
  newManaged,
  NOT_AVAILABLE,
  prepared,
  refOf,
  remove,
  services,
  textAt,
  useDatabase,
} from '../fixtures/collections.js';
import { must } from '../fixtures/must.js';

const store = useDatabase();

const { reading } = services;

function changesAt(
  collectionId: string,
  edition: number,
  page: { afterDocumentId?: string; limit: number },
): ReturnType<typeof reading.readEditionChanges> {
  return store.db.transaction((tx) =>
    reading.readEditionChanges(tx, refOf(collectionId, edition), page),
  );
}

// ---------------------------------------------------------------- the stored bodies

function prose(seed: string): string {
  return Array.from(
    { length: 400 },
    (_, i) =>
      `${seed} line ${String(i)} ${calculateDigest(`${seed}${String(i)}`).slice(0, 40)}`,
  ).join('\n');
}

test('DC-39 a version not live at the named edition is not available, with no fallback to another edition', async () => {
  const id = await newCollection(store.db);
  const first = (await commit(store.db, id, [create('a.md', 'one')])).at(
    'a.md',
  );
  await commit(store.db, id, [change(first, { body: 'two' })]);
  const readFirst = (edition: number) =>
    store.db.transaction((tx) =>
      reading.readDocumentAt(tx, {
        ref: refOf(id, edition),
        documentId: first.documentId,
        versionId: first.versionId,
        authorize: allow,
      }),
    );
  const live = await readFirst(1);
  assert.ok(live.kind === 'ok' && live.text === 'one');
  assert.deepEqual(await readFirst(0), NOT_AVAILABLE);
  assert.deepEqual(await readFirst(2), NOT_AVAILABLE);
});

test('DC-100 an excluded document takes no place on a page and never ends one', async () => {
  const id = await newCollection(store.db);
  const made = await commit(
    store.db,
    id,
    ['a', 'b', 'c', 'd'].map((path) => create(path, path)),
  );
  const page = async (afterPath?: string) => {
    const listed = await store.db.transaction((tx) =>
      reading.listDocumentsAt(tx, {
        ref: refOf(id, 1),
        authorize: allow,
        maskedDocumentIds: new Set([made.at('b').documentId]),
        limit: 2,
        ...(afterPath === undefined ? {} : { afterPath }),
      }),
    );
    assert.ok(listed.kind === 'ok');
    return [listed.documents.map((d) => d.path), listed.nextAfterPath];
  };
  assert.deepEqual(await page(), [['a', 'c'], 'c']);
  assert.deepEqual(await page('c'), [['d'], undefined]);
});

test('DC-102 listing narrows to a path prefix or one exact path before paging', async () => {
  const id = await newCollection(store.db);
  await commit(
    store.db,
    id,
    ['world/a.md', 'world/b.md', 'world/c.md', 'plans/p.md'].map((path) =>
      create(path, path),
    ),
  );
  const list = async (narrow: {
    path?: string;
    pathPrefix?: string;
    limit?: number;
  }) => {
    const page = await store.db.transaction((tx) =>
      reading.listDocumentsByPathAt(tx, {
        ref: refOf(id, 1),
        authorize: allow,
        ...narrow,
      }),
    );
    assert.ok(page.kind === 'ok', JSON.stringify(page));
    return [page.documents.map((d) => d.path), page.nextAfterPath];
  };
  assert.deepEqual(await list({ pathPrefix: 'world/', limit: 2 }), [
    ['world/a.md', 'world/b.md'],
    'world/b.md',
  ]);
  assert.deepEqual(await list({ path: 'plans/p.md' }), [
    ['plans/p.md'],
    undefined,
  ]);
  assert.deepEqual(await list({ path: 'plans/none.md' }), [[], undefined]);
  assert.deepEqual(await list({ pathPrefix: 'wor%' }), [[], undefined]);
});

test('DC-42 history lists the versions begun by the named edition, newest first, and its pages lose none', async () => {
  const id = await newCollection(store.db);
  let doc = (await commit(store.db, id, [create('1.md', 'one')])).at('1.md');
  for (const path of ['2.md', '3.md', '4.md']) {
    doc = (await commit(store.db, id, [change(doc, { path })])).at(path);
  }
  const page = async (beforeEdition?: number) => {
    const listed = await reading.readDocumentHistory(
      store.db,
      refOf(id, 3),
      doc.documentId,
      {
        authorize: allow,
        limit: 2,
        ...(beforeEdition === undefined ? {} : { beforeEdition }),
      },
    );
    assert.ok(listed.kind === 'ok', JSON.stringify(listed));
    return [
      listed.versions.map((v) => [v.fromEdition, v.path]),
      listed.nextBeforeEdition,
    ];
  };
  // The fourth edition is later than the one named.
  assert.deepEqual(await page(), [
    [
      [3, '3.md'],
      [2, '2.md'],
    ],
    2,
  ]);
  assert.deepEqual(await page(2), [[[1, '1.md']], undefined]);
});

test('DC-43 the changes of an edition are its added, changed, moved and removed documents, and its pages lose none', async () => {
  const id = await newCollection(store.db);
  const before = await commit(store.db, id, [
    create('changed.md', 'one'),
    create('moved.md', 'two'),
    create('removed.md', 'three'),
    create('untouched.md', 'four'),
  ]);
  const after = await commit(store.db, id, [
    change(before.at('changed.md'), { body: 'five' }),
    change(before.at('moved.md'), { path: 'to/moved.md' }),
    remove(before.at('removed.md')),
    create('added.md', 'six'),
  ]);
  const side = (at: typeof before, path: string) => ({
    versionId: at.at(path).versionId,
    path,
  });
  const expected = [
    {
      documentId: before.at('changed.md').documentId,
      before: side(before, 'changed.md'),
      after: side(after, 'changed.md'),
    },
    {
      documentId: before.at('moved.md').documentId,
      before: side(before, 'moved.md'),
      after: side(after, 'to/moved.md'),
    },
    {
      documentId: before.at('removed.md').documentId,
      before: side(before, 'removed.md'),
      after: null,
    },
    {
      documentId: after.at('added.md').documentId,
      before: null,
      after: side(after, 'added.md'),
    },
  ].sort((x, y) => (x.documentId < y.documentId ? -1 : 1));

  const first = await changesAt(id, 2, { limit: 3 });
  assert.deepEqual(first, { kind: 'ok', changes: expected.slice(0, 3) });
  assert.deepEqual(
    await changesAt(id, 2, {
      afterDocumentId: must(expected[2]).documentId,
      limit: 3,
    }),
    { kind: 'ok', changes: expected.slice(3) },
  );
});

test('DC-34 DC-43 an empty managed checkpoint is an edition with no changes', async () => {
  const manager = { scopeId: 'checkpoints', actorId: 'play' };
  const id = await newManaged(store.db, manager);
  await store.db.transaction((tx) =>
    services.managed.commitEdition(tx, manager, prepared(manager, id, 0, [])),
  );
  assert.deepEqual(await changesAt(id, 1, { limit: 10 }), {
    kind: 'ok',
    changes: [],
  });
});

test('DC-44 version metadata resolves only exact pairs live at the named edition of that collection', async () => {
  const id = await newCollection(store.db);
  const made = await commit(store.db, id, [
    create('a.md', 'a0', { title: 'Alpha', labels: ['lore'] }),
    create('b.md', 'b0', { title: 'Bravo' }),
  ]);
  const [a, b] = [made.at('a.md'), made.at('b.md')];
  const later = (
    await commit(store.db, id, [change(a, { title: 'Alpha two' })])
  ).at('a.md');
  const other = await newCollection(store.db);
  const foreign = (await commit(store.db, other, [create('x.md', 'x')])).at(
    'x.md',
  );
  // The pair of another edition, of another collection, and one document with another's version.
  const pairs = [a, later, foreign, { ...b, versionId: a.versionId }].map(
    ({ documentId, versionId }) => ({ documentId, versionId }),
  );
  const lookup = (edition: number) =>
    store.db.transaction((tx) =>
      reading.readVersionMetadata(tx, refOf(id, edition), pairs),
    );
  assert.deepEqual(
    await lookup(1),
    new Map([
      [
        a.documentId,
        { versionId: a.versionId, title: 'Alpha', labels: ['lore'] },
      ],
    ]),
  );
  assert.deepEqual(
    await lookup(2),
    new Map([
      [
        a.documentId,
        { versionId: later.versionId, title: 'Alpha two', labels: ['lore'] },
      ],
    ]),
  );
});

test('DC-76 a damaged body fails its version and those stored against it, and no other document', async () => {
  const id = await newCollection(store.db);
  const body = prose('alpha');
  const first = await commit(store.db, id, [
    create('a.md', body),
    create('b.md', 'beta'),
  ]);
  const a = first.at('a.md');
  const second = await commit(store.db, id, [
    change(a, { body: `${body}\none more line` }),
  ]);
  // Only a superuser with the store's guard triggers off can damage a stored body; the search text of
  // the current version would otherwise answer for it.
  const { admin } = store.fx;
  await admin.query(
    `
      DELETE FROM collection_search_text
      WHERE
        collection_id = $1
    `,
    [id],
  );
  await admin.query('set session_replication_role = replica');
  const damaged = await admin.query(
    `
      UPDATE stored_text AS base_text
      SET
        payload = set_byte(payload, 3, get_byte(payload, 3) # 255)
      WHERE
        base_text.scope_id = $1
        AND EXISTS (
          SELECT
            1
          FROM
            stored_text AS dependent
          WHERE
            dependent.scope_id = base_text.scope_id
            AND dependent.base_id = base_text.id
        )
    `,
    [id],
  );
  await admin.query('set session_replication_role = origin');
  assert.equal(damaged.rowCount, 1);

  for (const { edition } of [first, second]) {
    await assert.rejects(
      textAt(store.db, refOf(id, edition), a.documentId),
      CorruptContentError,
    );
  }
  assert.equal(
    await textAt(store.db, refOf(id, 1), first.at('b.md').documentId),
    'beta',
  );
});

test('DC-19 DC-76 a body whose chain has the greatest depth the store admits reads back exact', async () => {
  const id = await newCollection(store.db);
  const base = prose('deep');
  const revision = (n: number) => `${base}\nrevision ${String(n)}\n`;
  let doc = (await commit(store.db, id, [create('deep.md', revision(1))])).at(
    'deep.md',
  );
  for (let n = 2; n <= 34; n += 1) {
    doc = (await commit(store.db, id, [change(doc, { body: revision(n) })])).at(
      'deep.md',
    );
  }
  const deepest = await store.rows<{ edition: number; depth: number }>(sql`
    SELECT
      collection_document_version.from_edition AS edition,
      stored_text.depth
    FROM
      collection_document_version
      INNER JOIN stored_text ON stored_text.scope_id = collection_document_version.collection_id
      AND stored_text.id = collection_document_version.body_text_id
    WHERE
      collection_document_version.collection_id = ${id}
    ORDER BY
      stored_text.depth DESC
    LIMIT
      1
  `);
  assert.deepEqual(deepest, [{ edition: 33, depth: 32 }]);
  assert.equal(
    await textAt(store.db, refOf(id, 33), doc.documentId),
    revision(33),
  );
});
