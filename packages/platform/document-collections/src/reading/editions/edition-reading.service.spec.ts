import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tx } from '@offscreen/db';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  DirectoryNotFoundError,
  FileNotFoundError,
  IsDirectoryError,
  NotDirectoryError,
} from '@mastra/core/workspace';
import {
  CorruptContentError,
  calculateDigest,
} from '@offscreen/text-versioning';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  beginsOf,
  editionCheck,
  indexedTexts,
  liveDocuments,
  storedChains,
} from '../../../test/fixtures/statements.js';
import { DocumentTextService } from '../../texts/document-text.service.js';
import { SearchTextRepository } from '../../texts/search-text.repository.js';
import { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import { EditionReadingService } from './edition-reading.service.js';

const versions = new DocumentVersionRepository();
const reading = new EditionReadingService(
  new EditionRepository(),
  versions,
  new DocumentTextService(
    new SearchTextRepository(),
    versions,
    createTextStore(),
  ),
);

const ref = {
  collectionId: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c',
  edition: 2,
};
const { collectionId } = ref;
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const allow = (): Promise<void> => Promise.resolve(undefined);
const deny = () => Promise.reject(new Error('denied'));

/** A database of these statements; reads run inside one transaction. */
function fakeTx(...expected: ExpectedStatement[]) {
  const fake = scriptedDatabase(expected);
  return {
    fake,
    within: <T>(read: (tx: Tx) => Promise<T>) => fake.db.transaction(read),
  };
}

/** The version row of one live document whose body is the stored text `text-1`. */
const versionRow = {
  documentId: 'doc-1',
  versionId: 'ver-1',
  path: 'notes/a.md',
  title: 'A',
  mediaType: 'text/markdown',
  labels: [],
  utf8Bytes: 1,
  textId: 'text-1',
};
const liveVersion = liveDocuments(ref, [versionRow], 'doc-1');
const indexed = (rows: Record<string, unknown>[]) =>
  indexedTexts(collectionId, ['text-1'], rows);
const verified = (text: string) =>
  indexed([{ text_id: 'text-1', digest: calculateDigest(text), text }]);
/** The three reads of one readDocumentAt of `text`. */
const readOf = (text: string): ExpectedStatement[] => [
  editionCheck(ref),
  liveVersion,
  verified(text),
];
const readAt = (
  reads: ExpectedStatement[],
  selection: {
    documentId?: string;
    versionId?: string;
    range?: { start: number; end?: number };
  } = {},
) =>
  fakeTx(...reads).within((tx) =>
    reading.readDocumentAt(tx, {
      ref,
      documentId: 'doc-1',
      ...selection,
      authorize: allow,
    }),
  );

test('DC-47 a throwing authorize refuses every exact read before any query, and reaches the caller', async () => {
  const { fake, within } = fakeTx();
  await assert.rejects(
    within((tx) =>
      reading.readDocumentAt(tx, { ref, documentId: 'd', authorize: deny }),
    ),
    /denied/,
  );
  await assert.rejects(
    within((tx) => reading.listDocumentsAt(tx, { ref, authorize: deny })),
    /denied/,
  );
  await assert.rejects(
    within((tx) => reading.listDocumentsByPathAt(tx, { ref, authorize: deny })),
    /denied/,
  );
  await assert.rejects(
    reading.readDocumentHistory(fake.db, ref, ID, { authorize: deny }),
    /denied/,
  );
  assert.deepEqual(fake.queries(), []);
});

test('DC-39 a missing edition is not available and reads no document', async () => {
  const gone = editionCheck(ref, false);
  assert.deepEqual(await readAt([gone]), { kind: 'not-available' });
  assert.deepEqual(
    await fakeTx(gone).within((tx) =>
      reading.listDocumentsAt(tx, { ref, authorize: allow }),
    ),
    { kind: 'not-available' },
  );
  assert.deepEqual(
    await fakeTx(gone).within((tx) =>
      reading.listDocumentsByPathAt(tx, { ref, authorize: allow }),
    ),
    { kind: 'not-available' },
  );
  assert.deepEqual(
    await reading.readDocumentHistory(scriptedDatabase([gone]).db, ref, ID, {
      authorize: allow,
    }),
    { kind: 'not-available' },
  );
});

test('DC-39 a version that is not live at the named edition is not available', async () => {
  assert.deepEqual(
    await readAt([editionCheck(ref), liveDocuments(ref, [], 'd', 'old')], {
      documentId: 'd',
      versionId: 'old',
    }),
    { kind: 'not-available' },
  );
});

test('DC-45 a document is read whole, carrying its document id and version id', async () => {
  const got = await readAt(readOf('hello'));
  assert.ok(got.kind === 'ok');
  assert.equal(got.text, 'hello');
  assert.equal(got.documentId, 'doc-1');
  assert.equal(got.versionId, 'ver-1');
  assert.equal('textId' in got, false);
});

test('DC-41 a range read is exact, and a bad range is invalid-range', async () => {
  const text = 'a😀b'; // UTF-16 length 4
  const got = await readAt(readOf(text), { range: { start: 1, end: 3 } });
  assert.ok(got.kind === 'ok');
  assert.equal(got.text, '😀');
  assert.equal(got.utf16Length, 4);
  const rest = await readAt(readOf(text), { range: { start: 3 } });
  assert.ok(rest.kind === 'ok');
  assert.equal(rest.text, 'b');
  assert.deepEqual(
    await readAt(readOf(text), { range: { start: 0, end: 2 } }),
    { kind: 'invalid-range' },
  );
});

test('DC-76 a missing body, or indexed text that does not match its digest, fails the read with no text', async () => {
  for (const found of [
    indexed([]),
    // The search text row claims the digest of another body.
    indexed([
      {
        text_id: 'text-1',
        digest: calculateDigest('original'),
        text: 'tampered',
      },
    ]),
  ]) {
    await assert.rejects(
      readAt([
        editionCheck(ref),
        liveVersion,
        found,
        storedChains(collectionId, ['text-1'], []),
      ]),
      CorruptContentError,
    );
  }
});

const summary = (path: string) => ({
  documentId: path,
  versionId: `v-${path}`,
  path,
  title: path,
  mediaType: 'text/markdown',
  labels: [],
  utf8Bytes: 1,
});
const listed = (path: string) => ({
  ...summary(path),
  digest: calculateDigest(path),
});

test('DC-40 DC-47 the consumer listing names each text digest, holds the limit and continues', async () => {
  const page = await fakeTx(
    editionCheck(ref),
    liveDocuments(ref, [listed('a'), listed('b'), listed('c')], 3),
  ).within((tx) =>
    reading.listDocumentsAt(tx, { ref, limit: 2, authorize: allow }),
  );
  assert.deepEqual(page, {
    kind: 'ok',
    documents: [listed('a'), listed('b')],
    nextAfterPath: 'b',
  });
});

test('DC-87 a consumer listing page holds at most 100 documents and resumes after the path', async () => {
  for (const [limit, fetch] of [
    [undefined, 101],
    [101, 101],
  ] as const) {
    await fakeTx(editionCheck(ref), liveDocuments(ref, [], 'b', fetch)).within(
      (tx) =>
        reading.listDocumentsAt(tx, {
          ref,
          afterPath: 'b',
          ...(limit === undefined ? {} : { limit }),
          authorize: allow,
        }),
    );
  }
});

test('DC-58 DC-100 excluded ids are applied before paging, in lower case', async () => {
  const masked = 'AAAAAAAA-5B7D-4E8A-9C3B-1D2E3F4A5B6C';
  const { fake, within } = fakeTx(
    editionCheck(ref),
    liveDocuments(ref, [], masked.toLowerCase(), 101),
  );
  await within((tx) =>
    reading.listDocumentsAt(tx, {
      ref,
      maskedDocumentIds: new Set([masked]),
      authorize: allow,
    }),
  );
  assert.match(fake.queries()[1]?.text ?? '', /<> all\(array\[.*limit/);
});

test('DC-58 DC-100 a refused mask is invalid-query before authorize and any read', async () => {
  const bad = new Set(['not-a-uuid']);
  const never = () => Promise.reject(new Error('authorize ran'));
  const { fake, within } = fakeTx();
  const refused = { kind: 'invalid-query', reason: 'invalid-masked-id' };
  assert.deepEqual(
    await within((tx) =>
      reading.listDocumentsAt(tx, {
        ref,
        maskedDocumentIds: bad,
        authorize: never,
      }),
    ),
    refused,
  );
  assert.deepEqual(
    await reading.readDocumentHistory(fake.db, ref, ID, {
      maskedDocumentIds: bad,
      authorize: never,
    }),
    refused,
  );
  const tooMany = new Set(
    Array.from(
      { length: 5001 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    ),
  );
  assert.deepEqual(
    await reading.readDocumentHistory(fake.db, ref, ID, {
      maskedDocumentIds: tooMany,
      authorize: never,
    }),
    { kind: 'invalid-query', reason: 'too-many-masked' },
  );
  assert.deepEqual(fake.queries(), []);
});

test('DC-102 a path listing narrows by exact path or literal prefix and leaves digests out', async () => {
  const page = await fakeTx(
    editionCheck(ref),
    liveDocuments(ref, [listed('n/a')], 'n/a', 'n/', 'm', 101),
  ).within((tx) =>
    reading.listDocumentsByPathAt(tx, {
      ref,
      path: 'n/a',
      pathPrefix: 'n/',
      afterPath: 'm',
      authorize: allow,
    }),
  );
  assert.deepEqual(page, { kind: 'ok', documents: [summary('n/a')] });
  const empty = await fakeTx(
    editionCheck(ref),
    liveDocuments(ref, [], 'none'),
  ).within((tx) =>
    reading.listDocumentsByPathAt(tx, { ref, path: 'none', authorize: allow }),
  );
  assert.deepEqual(empty, { kind: 'ok', documents: [] });
});

test('DC-42 a history cursor that is not an edition number is invalid-cursor before any read', async () => {
  const fake = scriptedDatabase();
  assert.deepEqual(
    await reading.readDocumentHistory(fake.db, ref, ID, {
      authorize: allow,
      beforeEdition: 0,
    }),
    { kind: 'invalid-cursor' },
  );
  assert.deepEqual(fake.statements, []);
});

const version = (fromEdition: number) => ({
  documentId: ID,
  versionId: ID,
  fromEdition,
  toEdition: null,
  path: 'p',
  title: 't',
});
const historyRead = (
  rows: Record<string, unknown>[],
  ...values: unknown[]
): ExpectedStatement => ({
  statement: /from "collection_document_version" .*"from_edition" desc/,
  values: [collectionId, ID, ...values],
  answer: rows,
});

test('DC-42 DC-45 DC-99 history lists versions up to the edition with their ids, a page at a time', async () => {
  const fake = scriptedDatabase([
    editionCheck(ref),
    historyRead([version(3), version(2), version(1)], 3, 3),
  ]);
  const page = await reading.readDocumentHistory(fake.db, ref, ID, {
    authorize: allow,
    limit: 2,
  });
  assert.deepEqual(page, {
    kind: 'ok',
    versions: [version(3), version(2)],
    nextBeforeEdition: 2,
  });
  const older = scriptedDatabase([
    editionCheck(ref),
    historyRead([], 3, 2, 101),
  ]);
  assert.deepEqual(
    await reading.readDocumentHistory(older.db, ref, ID, {
      authorize: allow,
      beforeEdition: 2,
    }),
    { kind: 'ok', versions: [] },
  );
});

test('DC-42 a document with no version at the scope, a masked one or a non-UUID id is not available', async () => {
  const none = scriptedDatabase([editionCheck(ref), historyRead([])]);
  assert.deepEqual(
    await reading.readDocumentHistory(none.db, ref, ID, { authorize: allow }),
    { kind: 'not-available' },
  );
  for (const [documentId, maskedDocumentIds] of [
    ['not-a-uuid', undefined],
    [ID, new Set([ID])],
  ] as const) {
    const fake = scriptedDatabase([editionCheck(ref)]);
    assert.deepEqual(
      await reading.readDocumentHistory(fake.db, ref, documentId, {
        authorize: allow,
        maskedDocumentIds,
      }),
      { kind: 'not-available' },
    );
  }
});

test('DC-99 history runs in the transaction the caller gives, and opens one for a database', async () => {
  const given = scriptedDatabase([
    editionCheck(ref),
    historyRead([version(1)]),
  ]);
  await given.db.transaction((tx) =>
    reading.readDocumentHistory(tx, ref, ID, { authorize: allow }),
  );
  assert.equal(
    given.statements.filter(({ text }) => /^savepoint/i.test(text)).length,
    0,
  );
  assert.equal(beginsOf(given).length, 1);
  const own = scriptedDatabase([editionCheck(ref), historyRead([version(1)])]);
  await reading.readDocumentHistory(own.db, ref, ID, { authorize: allow });
  assert.equal(beginsOf(own).length, 1);
});

test('DC-43 an edition with no predecessor or a missing one has no changes to read', async () => {
  const genesis = fakeTx();
  assert.deepEqual(
    await genesis.within((tx) =>
      reading.readEditionChanges(
        tx,
        { collectionId, edition: 0 },
        { limit: 10 },
      ),
    ),
    { kind: 'not-available' },
  );
  assert.deepEqual(genesis.fake.queries(), []);
  const one = fakeTx({
    statement: 'from "collection_edition"',
    values: [collectionId, 1, 2],
    answer: [{ edition: 1 }],
  });
  assert.deepEqual(
    await one.within((tx) =>
      reading.readEditionChanges(tx, ref, { limit: 10 }),
    ),
    { kind: 'not-available' },
  );
});

const both: ExpectedStatement = {
  statement: 'from "collection_edition"',
  values: [collectionId, 1, 2],
  answer: [{ edition: 1 }, { edition: 2 }],
};

test('DC-43 changes name the version on each side, null where the document was added or removed', async () => {
  const { within } = fakeTx(both, {
    statement: 'with "ended" as',
    answer: [
      {
        documentId: 'added',
        beforeVersionId: null,
        beforePath: null,
        afterVersionId: 'v2',
        afterPath: 'b',
      },
      {
        documentId: 'removed',
        beforeVersionId: 'v1',
        beforePath: 'a',
        afterVersionId: null,
        afterPath: null,
      },
    ],
  });
  assert.deepEqual(
    await within((tx) => reading.readEditionChanges(tx, ref, { limit: 10 })),
    {
      kind: 'ok',
      changes: [
        {
          documentId: 'added',
          before: null,
          after: { versionId: 'v2', path: 'b' },
        },
        {
          documentId: 'removed',
          before: { versionId: 'v1', path: 'a' },
          after: null,
        },
      ],
    },
  );
});

test('DC-43 DC-87 changes come 1 to 100 at a time, after the document id given', async () => {
  for (const [limit, held] of [
    [0, 1],
    [2.9, 2],
    [100, 100],
    [101, 100],
  ] as const) {
    await fakeTx(both, {
      statement: /order by coalesce/,
      values: [ID, held],
    }).within((tx) =>
      reading.readEditionChanges(tx, ref, { limit, afterDocumentId: ID }),
    );
  }
});

test('DC-44 metadata returns only the exact (document, version) pairs live at the edition', async () => {
  const { within } = fakeTx(
    liveDocuments(
      ref,
      [
        { documentId: 'd1', versionId: 'v1', title: 'One', labels: ['x'] },
        // v2 is live, but under another document than the pair asked for.
        { documentId: 'd3', versionId: 'v2', title: 'Other', labels: [] },
      ],
      'v1',
      'v2',
    ),
  );
  const got = await within((tx) =>
    reading.readVersionMetadata(tx, ref, [
      { documentId: 'd1', versionId: 'v1' },
      { documentId: 'd2', versionId: 'v2' },
      { documentId: 'd4', versionId: 'v1' },
    ]),
  );
  assert.deepEqual(
    [...got],
    [['d1', { versionId: 'v1', title: 'One', labels: ['x'] }]],
  );
});

test('DC-44 DC-87 more than 5,000 pairs are refused before any read, and no pair asks nothing', async () => {
  const pairs = (count: number) =>
    Array.from({ length: count }, () => ({
      documentId: 'd',
      versionId: 'v',
    }));
  const none = fakeTx();
  await assert.rejects(
    none.within((tx) => reading.readVersionMetadata(tx, ref, pairs(5001))),
    RangeError,
  );
  assert.equal(
    (await none.within((tx) => reading.readVersionMetadata(tx, ref, []))).size,
    0,
  );
  assert.deepEqual(none.fake.queries(), []);
  await fakeTx(liveDocuments(ref, [], 'v')).within((tx) =>
    reading.readVersionMetadata(tx, ref, pairs(5000)),
  );
});

const stamp = '2026-01-01T00:00:00Z';
const fileRow = {
  documentId: 'doc-1',
  textId: 'text-1',
  utf8Bytes: 5,
  modifiedAt: stamp,
};
const fileAt = (path: string, rows: Record<string, unknown>[] = [fileRow]) => ({
  ...liveDocuments(ref, rows, path),
  statement: /from "collection_document_version" .*"path" = /,
});
const anyUnder = (folder: string, found: boolean): ExpectedStatement => ({
  ...liveDocuments(
    ref,
    found ? [{ path: `${folder}/a` }] : [],
    `${folder}/`,
    1,
  ),
});

test('DC-60 a file is read by its logical path with its document id', async () => {
  const { within } = fakeTx(fileAt('a.md'), verified('hello'));
  assert.deepEqual(await within((tx) => reading.readFile(tx, ref, '/a.md')), {
    documentId: 'doc-1',
    path: 'a.md',
    text: 'hello',
  });
});

test('DC-60 DC-61 reading a directory, a missing file or an invalid path fails by its kind', async () => {
  await assert.rejects(
    fakeTx(fileAt('dir', []), anyUnder('dir', true)).within((tx) =>
      reading.readFile(tx, ref, '/dir'),
    ),
    IsDirectoryError,
  );
  await assert.rejects(
    fakeTx(fileAt('no', []), anyUnder('no', false)).within((tx) =>
      reading.readFile(tx, ref, '/no'),
    ),
    FileNotFoundError,
  );
  const root = fakeTx();
  await assert.rejects(
    root.within((tx) => reading.readFile(tx, ref, '/')),
    IsDirectoryError,
  );
  const invalid = fakeTx();
  await assert.rejects(
    invalid.within((tx) => reading.readFile(tx, ref, '../x')),
    FileNotFoundError,
  );
  await assert.rejects(
    invalid.within((tx) => reading.statFile(tx, ref, '../x')),
    FileNotFoundError,
  );
  await assert.rejects(
    invalid.within((tx) => reading.readDirectory(tx, ref, '../x')),
    DirectoryNotFoundError,
  );
  assert.equal(
    await invalid.within((tx) => reading.fileExists(tx, ref, '../x')),
    false,
  );
  assert.deepEqual(invalid.fake.queries(), []);
});

test('DC-60 exists answers for a file, a directory derived from paths, and neither', async () => {
  const exists = (path: string, ...reads: ExpectedStatement[]) =>
    fakeTx(...reads).within((tx) => reading.fileExists(tx, ref, path));
  assert.equal(await exists('/notes/a.md', fileAt('notes/a.md')), true);
  assert.equal(
    await exists('/notes', fileAt('notes', []), anyUnder('notes', true)),
    true,
  );
  assert.equal(
    await exists('/missing', fileAt('missing', []), anyUnder('missing', false)),
    false,
  );
  assert.equal(await exists('/'), true);
});

test('DC-60 stat gives a file its size and date, and a directory the date of the edition', async () => {
  const stat = (path: string, ...reads: ExpectedStatement[]) =>
    fakeTx(...reads).within((tx) => reading.statFile(tx, ref, path));
  const date = new Date(stamp);
  assert.deepEqual(await stat('/notes/a.md', fileAt('notes/a.md')), {
    name: 'a.md',
    path: '/notes/a.md',
    type: 'file',
    size: 5,
    createdAt: date,
    modifiedAt: date,
  });
  const created: ExpectedStatement = {
    statement: 'from "collection_edition"',
    values: [collectionId, 2],
    answer: [{ createdAt: stamp }],
  };
  assert.deepEqual(
    await stat('/n', fileAt('n', []), anyUnder('n', true), created),
    {
      name: 'n',
      path: '/n',
      type: 'directory',
      size: 0,
      createdAt: date,
      modifiedAt: date,
    },
  );
  assert.equal((await stat('/', created)).path, '/');
  await assert.rejects(
    stat('/no', fileAt('no', []), anyUnder('no', false)),
    FileNotFoundError,
  );
});

test('DC-60 a directory listing refuses a file and a folder with nothing under it; the root may be empty', async () => {
  const list = (path: string, ...reads: ExpectedStatement[]) =>
    fakeTx(...reads).within((tx) => reading.readDirectory(tx, ref, path));
  await assert.rejects(list('/a.md', fileAt('a.md')), NotDirectoryError);
  await assert.rejects(
    list('/no', fileAt('no', []), liveDocuments(ref, [], 'no/')),
    DirectoryNotFoundError,
  );
  assert.deepEqual(await list('/', liveDocuments(ref, [])), []);
  assert.deepEqual(
    await list(
      '/notes',
      fileAt('notes', []),
      liveDocuments(
        ref,
        [{ path: 'notes/b.md', utf8Bytes: 2, modifiedAt: stamp }],
        'notes/',
      ),
    ),
    [{ name: 'b.md', type: 'file', size: 2 }],
  );
});

const failure = (code: string) =>
  Object.assign(new Error('Failed query'), { cause: { code } });

test('DC-77 a read snapshot is repeatable read, retried once on a serialization failure', async () => {
  const { db, statements } = scriptedDatabase();
  let calls = 0;
  assert.equal(
    await reading.readSnapshot(db, () => {
      calls += 1;
      return calls === 1
        ? Promise.reject(failure('40001'))
        : Promise.resolve('ok');
    }),
    'ok',
  );
  assert.equal(calls, 2);
  assert.deepEqual(
    statements
      .filter(({ text }) => /^begin/i.test(text))
      .map(({ text }) => /repeatable read/i.test(text)),
    [true, true],
  );
});

test('DC-77 a second serialization failure and any other error are thrown', async () => {
  const { db } = scriptedDatabase();
  for (const [code, attempts] of [
    ['40001', 2],
    ['23505', 1],
  ] as const) {
    let calls = 0;
    await assert.rejects(
      reading.readSnapshot(db, () => {
        calls += 1;
        return Promise.reject(failure(code));
      }),
      /Failed query/,
    );
    assert.equal(calls, attempts, code);
  }
});
