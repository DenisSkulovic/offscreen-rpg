import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tx } from '@offscreen/db';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  editionCheck,
  indexedTexts,
  liveDocuments,
  membership,
  storedChains,
} from '../fixtures/statements.js';
import {
  CorruptContentError,
  calculateDigest,
} from '@offscreen/text-versioning';
import { createDocumentCollectionServices } from '../../src/document-collections.module.js';

const snapshot = createDocumentCollectionServices();

/** A database of these statements; reads run inside one transaction. */
function fakeTx(...expected: ExpectedStatement[]) {
  const { db } = scriptedDatabase(expected);
  return {
    db,
    within: <T>(read: (tx: Tx) => Promise<T>) => db.transaction(read),
  };
}

const ref = {
  collectionId: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c',
  edition: 2,
};
const allow = (): Promise<void> => Promise.resolve(undefined);

/** The version row of one live document whose body is the stored text `text-1`. */
const versionRow = () => ({
  documentId: 'doc-1',
  versionId: 'ver-1',
  path: 'notes/a.md',
  title: 'A',
  mediaType: 'text/markdown',
  labels: [],
  utf8Bytes: 1,
  textId: 'text-1',
});

/** The live version of `doc-1` at the edition, and its indexed body. */
const liveVersion = liveDocuments(ref, [versionRow()], 'doc-1');
const indexed = (rows: Record<string, unknown>[]) =>
  indexedTexts(ref.collectionId, ['text-1'], rows);

/** The three reads of one readDocumentAt of `text`. */
const readOf = (text: string): ExpectedStatement[] => [
  editionCheck(ref),
  liveVersion,
  indexed([{ text_id: 'text-1', digest: calculateDigest(text), text }]),
];

/** A collection a member reads, before its edition is looked up. */
const root: ExpectedStatement = {
  statement: 'from "document_collection"',
  values: [ref.collectionId],
  answer: [{ mode: 'ordinary', retiredAt: null }],
};

test('DC-47 a throwing authorize refuses both exact reads before any query', async () => {
  const fake = fakeTx();
  const authorize = () => {
    return Promise.reject(new Error('denied'));
  };
  await assert.rejects(
    fake.within((tx) =>
      snapshot.reading.readDocumentAt(tx, {
        ref,
        documentId: 'd',
        authorize,
      }),
    ),
    /denied/,
  );
  await assert.rejects(
    fake.within((tx) =>
      snapshot.reading.listDocumentsAt(tx, { ref, authorize }),
    ),
    /denied/,
  );
});

test('DC-39 a missing edition is not available and reads no document', async () => {
  const fake = fakeTx(editionCheck(ref, false));
  assert.deepEqual(
    await fake.within((tx) =>
      snapshot.reading.readDocumentAt(tx, {
        ref,
        documentId: 'd',
        authorize: allow,
      }),
    ),
    { kind: 'not-available' },
  );
  const again = fakeTx(editionCheck(ref, false));
  assert.deepEqual(
    await again.within((tx) =>
      snapshot.reading.listDocumentsAt(tx, { ref, authorize: allow }),
    ),
    {
      kind: 'not-available',
    },
  );
});

test('DC-39 a version that is not live at the named edition is not available', async () => {
  const fake = fakeTx(editionCheck(ref), liveDocuments(ref, [], 'd', 'old'));
  assert.deepEqual(
    await fake.within((tx) =>
      snapshot.reading.readDocumentAt(tx, {
        ref,
        documentId: 'd',
        versionId: 'old',
        authorize: allow,
      }),
    ),
    { kind: 'not-available' },
  );
});

test('DC-40 a list page ends at its limit and continues after its last path', async () => {
  const row = (path: string) => ({
    documentId: path,
    versionId: `v-${path}`,
    path,
    title: path,
    mediaType: 'text/markdown',
    labels: [],
    utf8Bytes: 1,
  });
  const fake = fakeTx(
    editionCheck(ref),
    liveDocuments(ref, [row('a'), row('b'), row('c')], 3),
  );
  const page = await fake.within((tx) =>
    snapshot.reading.listDocumentsAt(tx, {
      ref,
      limit: 2,
      authorize: allow,
    }),
  );
  assert.ok(page.kind === 'ok');
  assert.deepEqual(
    page.documents.map((d) => d.path),
    ['a', 'b'],
  );
  assert.equal(page.nextAfterPath, 'b');
});

test('DC-47 the listing for consumers names each text digest and the one for members leaves it out', async () => {
  const summary = {
    documentId: 'doc-1',
    versionId: 'ver-1',
    path: 'notes/a.md',
    title: 'A',
    mediaType: 'text/markdown',
    labels: [],
    utf8Bytes: 1,
  };
  const listed = { ...summary, digest: calculateDigest('a') };
  const consumer = await fakeTx(
    editionCheck(ref),
    liveDocuments(ref, [listed]),
  ).within((tx) =>
    snapshot.reading.listDocumentsAt(tx, { ref, authorize: allow }),
  );
  assert.deepEqual(consumer, { kind: 'ok', documents: [listed] });

  const member = fakeTx(
    root,
    membership(ref.collectionId, 'u-1', 'reader'),
    editionCheck(ref),
    liveDocuments(ref, [listed]),
  );
  const members =
    await createDocumentCollectionServices().members.listDocuments(
      member.db,
      { userId: 'u-1' },
      { ref },
    );
  assert.deepEqual(members, { kind: 'ok', documents: [summary] });
});

test('DC-39 the listing for members is not available to a non-member or for a missing edition', async () => {
  for (const reads of [
    [membership(ref.collectionId, 'u-1', undefined)],
    [membership(ref.collectionId, 'u-1', 'reader'), editionCheck(ref, false)],
  ]) {
    const fake = fakeTx(root, ...reads);
    assert.deepEqual(
      await createDocumentCollectionServices().members.listDocuments(
        fake.db,
        { userId: 'u-1' },
        { ref },
      ),
      { kind: 'not-available' },
    );
  }
});

test('DC-41 a range read is exact, and an out-of-bounds or pair-splitting range is invalid-range', async () => {
  const text = 'a😀b'; // UTF-16 length 4
  const read = (range: { start: number; end?: number }) =>
    fakeTx(...readOf(text)).within((tx) =>
      snapshot.reading.readDocumentAt(tx, {
        ref,
        documentId: 'doc-1',
        range,
        authorize: allow,
      }),
    );
  const whole = await fakeTx(...readOf(text)).within((tx) =>
    snapshot.reading.readDocumentAt(tx, {
      ref,
      documentId: 'doc-1',
      authorize: allow,
    }),
  );
  assert.ok(whole.kind === 'ok');
  assert.equal(whole.text, text);
  for (const [start, end, expected] of [
    [0, 4, text],
    [1, 3, '😀'],
    [3, 4, 'b'],
  ] as const) {
    const got = await read({ start, end });
    assert.ok(got.kind === 'ok');
    assert.equal(got.text, expected);
  }
  for (const [start, end] of [
    [2, 4],
    [0, 2],
    [3, 2],
    [0, 5],
    [-1, 2],
    [0.5, 2],
  ] as const) {
    assert.deepEqual(await read({ start, end }), { kind: 'invalid-range' });
  }
});

test('DC-45 a document read carries its document id and version id', async () => {
  const got = await fakeTx(...readOf('hello')).within((tx) =>
    snapshot.reading.readDocumentAt(tx, {
      ref,
      documentId: 'doc-1',
      authorize: allow,
    }),
  );
  assert.ok(got.kind === 'ok');
  assert.equal(got.documentId, 'doc-1');
  assert.equal(got.versionId, 'ver-1');
});

test('DC-44 metadata returns only the exact (document, version) pairs live at the edition', async () => {
  const fake = fakeTx(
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
  const got = await fake.within((tx) =>
    snapshot.reading.readVersionMetadata(tx, ref, [
      { documentId: 'd1', versionId: 'v1' },
      { documentId: 'd2', versionId: 'v2' },
    ]),
  );
  assert.deepEqual(
    [...got],
    [['d1', { versionId: 'v1', title: 'One', labels: ['x'] }]],
  );
});

test('DC-76 a missing body fails the read with an integrity error, not not-available', async () => {
  const fake = fakeTx(
    editionCheck(ref),
    liveVersion,
    indexed([]),
    storedChains(ref.collectionId, ['text-1'], []),
  );
  await assert.rejects(
    fake.within((tx) =>
      snapshot.reading.readDocumentAt(tx, {
        ref,
        documentId: 'doc-1',
        authorize: allow,
      }),
    ),
    CorruptContentError,
  );
});

test('DC-67 DC-76 indexed text that does not match its digest is never returned; with no committed body the read fails', async () => {
  const tampered = [
    editionCheck(ref),
    liveVersion,
    // The search text row claims the digest of another body.
    indexed([
      {
        text_id: 'text-1',
        digest: calculateDigest('original'),
        text: 'tampered',
      },
    ]),
    storedChains(ref.collectionId, ['text-1'], []),
  ];
  await assert.rejects(
    fakeTx(...tampered).within((tx) =>
      snapshot.reading.readDocumentAt(tx, {
        ref,
        documentId: 'doc-1',
        authorize: allow,
      }),
    ),
    CorruptContentError,
  );
});
