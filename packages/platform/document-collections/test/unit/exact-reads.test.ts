import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tx } from '@offscreen/db';
import type { ScriptedAnswer } from '@offscreen/db/testing';
import { queriesOf, queuedDatabase } from '../fixtures/queued-database.js';
import { CorruptContentError, digestOf } from '@offscreen/text-versioning';
import {
  listDocuments,
  listDocumentsAt,
  readDocumentAt,
  readVersionMetadata,
} from '../../src/index.js';

/** A scripted database: every query takes the next canned answer; reads run inside one transaction. */
function fakeTx(answers: ScriptedAnswer[] = []) {
  const { db, statements } = queuedDatabase(answers);
  return {
    within: <T>(read: (tx: Tx) => Promise<T>) => db.transaction(read),
    queries: () => queriesOf(statements),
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

/** Canned answers for one readDocumentAt: the edition exists, the version is live, its body is indexed. */
const readOf = (text: string): ScriptedAnswer[] => [
  [{ edition: 2 }],
  [versionRow()],
  { rows: [{ text_id: 'text-1', digest: digestOf(text), text }] },
];

test('DC-47 a throwing authorize refuses both exact reads before any query', async () => {
  const fake = fakeTx();
  const authorize = () => {
    return Promise.reject(new Error('denied'));
  };
  await assert.rejects(
    fake.within((tx) =>
      readDocumentAt(tx, { ref, documentId: 'd', authorize }),
    ),
    /denied/,
  );
  await assert.rejects(
    fake.within((tx) => listDocumentsAt(tx, { ref, authorize })),
    /denied/,
  );
  assert.deepEqual(fake.queries(), []);
});

test('DC-39 a missing edition is not available and reads no document', async () => {
  const fake = fakeTx([[]]);
  assert.deepEqual(
    await fake.within((tx) =>
      readDocumentAt(tx, { ref, documentId: 'd', authorize: allow }),
    ),
    { kind: 'not-available' },
  );
  assert.equal(fake.queries().length, 1);
  const again = fakeTx([[]]);
  assert.deepEqual(
    await again.within((tx) => listDocumentsAt(tx, { ref, authorize: allow })),
    {
      kind: 'not-available',
    },
  );
  assert.equal(again.queries().length, 1);
});

test('DC-39 a version that is not live at the named edition is not available', async () => {
  const fake = fakeTx([[{ edition: 2 }], []]);
  assert.deepEqual(
    await fake.within((tx) =>
      readDocumentAt(tx, {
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
  const fake = fakeTx([[{ edition: 2 }], [row('a'), row('b'), row('c')]]);
  const page = await fake.within((tx) =>
    listDocumentsAt(tx, {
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
  const listed = { ...summary, digest: digestOf('a') };
  const consumer = await fakeTx([[{ edition: 2 }], [listed]]).within((tx) =>
    listDocumentsAt(tx, { ref, authorize: allow }),
  );
  assert.deepEqual(consumer, { kind: 'ok', documents: [listed] });

  const members = await fakeTx([
    [{ mode: 'ordinary', retiredAt: null }],
    [{ role: 'reader' }],
    [{ edition: 2 }],
    [listed],
  ]).within((tx) => listDocuments(tx, { userId: 'u-1' }, { ref }));
  assert.deepEqual(members, { kind: 'ok', documents: [summary] });
});

test('DC-39 the listing for members is not available to a non-member or for a missing edition', async () => {
  const root = [{ mode: 'ordinary', retiredAt: null }];
  for (const answers of [
    [root, []],
    [root, [{ role: 'reader' }], []],
  ]) {
    const fake = fakeTx(answers);
    assert.deepEqual(
      await fake.within((tx) => listDocuments(tx, { userId: 'u-1' }, { ref })),
      { kind: 'not-available' },
    );
    assert.equal(fake.queries().length, answers.length);
  }
});

test('DC-41 a range read is exact, and an out-of-bounds or pair-splitting range is invalid-range', async () => {
  const text = 'a😀b'; // UTF-16 length 4
  const read = (range: { start: number; end?: number }) =>
    fakeTx(readOf(text)).within((tx) =>
      readDocumentAt(tx, {
        ref,
        documentId: 'doc-1',
        range,
        authorize: allow,
      }),
    );
  const whole = await fakeTx(readOf(text)).within((tx) =>
    readDocumentAt(tx, {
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
  const got = await fakeTx(readOf('hello')).within((tx) =>
    readDocumentAt(tx, {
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
  const fake = fakeTx([
    [
      { documentId: 'd1', versionId: 'v1', title: 'One', labels: ['x'] },
      // v2 is live, but under another document than the pair asked for.
      { documentId: 'd3', versionId: 'v2', title: 'Other', labels: [] },
    ],
  ]);
  const got = await fake.within((tx) =>
    readVersionMetadata(tx, ref, [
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
  const fake = fakeTx([
    [{ edition: 2 }],
    [versionRow()],
    { rows: [] }, // not indexed
    { rows: [] }, // no stored text
  ]);
  await assert.rejects(
    fake.within((tx) =>
      readDocumentAt(tx, { ref, documentId: 'doc-1', authorize: allow }),
    ),
    CorruptContentError,
  );
});

test('DC-67 DC-76 indexed text that does not match its digest is never returned; with no committed body the read fails', async () => {
  const tampered = readOf('tampered');
  // The search text row claims the digest of another body.
  tampered[1] = [versionRow()];
  tampered[2] = {
    rows: [
      { text_id: 'text-1', digest: digestOf('original'), text: 'tampered' },
    ],
  };
  tampered.push({ rows: [] }); // no committed content row
  await assert.rejects(
    fakeTx(tampered).within((tx) =>
      readDocumentAt(tx, {
        ref,
        documentId: 'doc-1',
        authorize: allow,
      }),
    ),
    CorruptContentError,
  );
});
