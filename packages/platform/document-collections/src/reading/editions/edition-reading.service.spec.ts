import { expect, test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import {
  calculateDigest,
  CorruptContentError,
} from '@offscreen/text-versioning';
import {
  bodyReads,
  bothEditions,
  changeRows,
  COLLECTION,
  DOCUMENT,
  documentReads,
  historyRows,
  makePairs,
  makeRow,
  makeSummary,
  makeVersion,
  ref,
} from '../../../test/fixtures/document-rows.js';
import { makeEditionReads } from '../../../test/fixtures/edition-reads.js';
import {
  beginsOf,
  editionCheck,
  indexedTexts,
  liveDocuments,
  storedChains,
} from '../../../test/fixtures/statements.js';
import { makeTextService } from '../../../test/fixtures/text-service.js';
import { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import { EditionReadingService } from './edition-reading.service.js';

/** Every read that runs the consumer's authorization, as `setup` names it. */
const READS = [
  { read: 'readDocument' },
  { read: 'listDocuments' },
  { read: 'listByPath' },
  { read: 'readHistory' },
] as const;

function setup(given: readonly ExpectedStatement[] = []) {
  const versions = new DocumentVersionRepository();
  const editionReadingService = new EditionReadingService(
    new EditionRepository(),
    versions,
    makeTextService(),
  );
  const database = scriptedDatabase(given);
  return {
    editionReadingService,
    database,
    queries: database.queries,
    ...makeEditionReads(editionReadingService, database.db),
  };
}

test.each(READS)(
  'DC-47 DC-133 $read whose authorization throws reads nothing, and the error reaches the caller',
  async ({ read }) => {
    const { [read]: ask, queries } = setup();

    const reading = ask({
      authorize: () => Promise.reject(new Error('denied')),
    });

    await expect(reading).rejects.toThrow('denied');
    expect(queries()).toStrictEqual([]);
  },
);

test.each(READS)(
  'DC-39 DC-134 $read of a missing edition is not available',
  async ({ read }) => {
    const { [read]: ask } = setup([editionCheck(ref, false)]);

    const result = await ask();

    expect(result).toStrictEqual({ kind: 'not_available' });
  },
);

test('DC-39 a version that is not live at the edition is not available', async () => {
  const { readDocument } = setup([
    editionCheck(ref),
    liveDocuments(ref, [], DOCUMENT, 'old'),
  ]);

  const result = await readDocument({ versionId: 'old' });

  expect(result).toStrictEqual({ kind: 'not_available' });
});

test('DC-41 DC-45 a document is read whole, with its document and version id', async () => {
  const { readDocument } = setup(bodyReads('hello'));

  const result = await readDocument();

  expect(result).toStrictEqual({
    kind: 'ok',
    ...makeSummary('a.md'),
    documentId: DOCUMENT,
    utf16Length: 5,
    text: 'hello',
  });
});

test.each([
  { range: { start: 1, end: 3 }, expected: { kind: 'ok', text: '😀' } },
  { range: { start: 3 }, expected: { kind: 'ok', text: 'b' } },
  { range: { start: 0, end: 2 }, expected: { kind: 'invalid_range' } },
  { range: { start: 0, end: 5 }, expected: { kind: 'invalid_range' } },
])(
  'DC-41 the range $range of four units answers $expected',
  async ({ range, expected }) => {
    const { readDocument } = setup(bodyReads('a😀b'));

    const result = await readDocument({ range });

    expect(result).toMatchObject(expected);
  },
);

test.each([
  { body: 'missing', found: [] },
  {
    body: 'tampered with',
    found: [
      {
        text_id: 'text-1',
        digest: calculateDigest('original'),
        text: 'tampered',
      },
    ],
  },
])('DC-76 a document whose body is $body fails the read', async ({ found }) => {
  const { readDocument } = setup([
    ...documentReads(),
    indexedTexts(COLLECTION, ['text-1'], found),
    storedChains(COLLECTION, ['text-1'], []),
  ]);

  const reading = readDocument();

  await expect(reading).rejects.toThrow(CorruptContentError);
});

test('DC-40 DC-135 a listing holds its limit, gives the digest of each text and continues', async () => {
  const { listDocuments } = setup([
    editionCheck(ref),
    liveDocuments(ref, [makeRow('a'), makeRow('b'), makeRow('c')], 3),
  ]);

  const page = await listDocuments({ limit: 2 });

  expect(page).toStrictEqual({
    kind: 'ok',
    documents: [makeRow('a'), makeRow('b')],
    nextAfterPath: 'b',
  });
});

test('DC-40 DC-58 DC-100 DC-151 a listing leaves the excluded ids out before it takes at most 100 after the path', async () => {
  const masked = 'AAAAAAAA-5B7D-4E8A-9C3B-1D2E3F4A5B6C';
  const { listDocuments, queries } = setup([
    editionCheck(ref),
    liveDocuments(ref, [], masked.toLowerCase(), 'b', 101),
  ]);

  await listDocuments({
    afterPath: 'b',
    limit: 101,
    maskedDocumentIds: new Set([masked]),
  });

  expect(queries()[1]?.text).toMatch(/<> ALL \(ARRAY\[.* limit /);
});

test('DC-136 a listing with an excluded id that is no UUID is refused before anything is read', async () => {
  const { listDocuments, queries } = setup();

  const result = await listDocuments({ maskedDocumentIds: new Set(['one']) });

  expect(result).toStrictEqual({
    kind: 'invalid_query',
    reason: 'invalid_masked_id',
  });
  expect(queries()).toStrictEqual([]);
});

test('DC-102 a listing by path asks for the exact path and the literal prefix, and leaves digests out', async () => {
  const { listByPath } = setup([
    editionCheck(ref),
    liveDocuments(ref, [makeRow('n/a')], 'n/a', 'n/', 'm', 101),
  ]);

  const page = await listByPath({
    path: 'n/a',
    pathPrefix: 'n/',
    afterPath: 'm',
  });

  expect(page).toStrictEqual({ kind: 'ok', documents: [makeSummary('n/a')] });
});

test('DC-42 DC-45 a history gives versions with their ids and says how to go on', async () => {
  const { readHistory } = setup([
    editionCheck(ref),
    historyRows([makeVersion(3), makeVersion(2), makeVersion(1)], 3, 3),
  ]);

  const page = await readHistory({ limit: 2 });

  expect(page).toStrictEqual({
    kind: 'ok',
    versions: [makeVersion(3), makeVersion(2)],
    nextBeforeEdition: 2,
  });
});

test('DC-42 a history before an edition with no version is an empty page', async () => {
  const { readHistory } = setup([
    editionCheck(ref),
    historyRows([], 3, 2, 101),
  ]);

  const page = await readHistory({ beforeEdition: 2 });

  expect(page).toStrictEqual({ kind: 'ok', versions: [] });
});

test.each([
  {
    fault: 'an unreadable cursor',
    options: { beforeEdition: 0 },
    expected: { kind: 'invalid_cursor' },
  },
  {
    fault: 'an excluded id that is no UUID',
    options: { maskedDocumentIds: new Set(['one']) },
    expected: { kind: 'invalid_query', reason: 'invalid_masked_id' },
  },
])(
  'DC-42 DC-136 a history with $fault is refused before a transaction opens',
  async ({ options, expected }) => {
    const { editionReadingService, database } = setup();

    const result = await editionReadingService.readDocumentHistory(
      database.db,
      ref,
      DOCUMENT,
      { authorize: () => Promise.resolve(), ...options },
    );

    expect(result).toStrictEqual(expected);
    expect(database.statements).toStrictEqual([]);
  },
);

test.each([
  { document: 'without a version', id: DOCUMENT, reads: [historyRows([])] },
  { document: 'whose id is no UUID', id: 'one', reads: [] },
  {
    document: 'that is excluded',
    id: DOCUMENT,
    masked: new Set([DOCUMENT]),
    reads: [],
  },
])(
  'DC-58 DC-112 the history of a document $document is not available',
  async ({ id, masked, reads }) => {
    const { readHistory } = setup([editionCheck(ref), ...reads]);

    const result = await readHistory({ maskedDocumentIds: masked }, id);

    expect(result).toStrictEqual({ kind: 'not_available' });
  },
);

test('DC-99 a history that is given no transaction opens one', async () => {
  const { editionReadingService, database } = setup([
    editionCheck(ref),
    historyRows([makeVersion(1)]),
  ]);

  await editionReadingService.readDocumentHistory(database.db, ref, DOCUMENT, {
    authorize: () => Promise.resolve(),
  });

  expect(beginsOf(database)).toHaveLength(1);
});

test('DC-99 a history that is given a transaction runs in it', async () => {
  const { readHistory, database } = setup([
    editionCheck(ref),
    historyRows([makeVersion(1)]),
  ]);

  await readHistory();

  expect(
    database.statements.filter(({ text }) => /^(begin|savepoint)/i.test(text)),
  ).toHaveLength(1);
});

test.each([
  { edition: 0, given: [] },
  { edition: 2, given: [{ ...bothEditions, answer: [{ edition: 1 }] }] },
])(
  'DC-39 DC-43 the changes of edition $edition without both editions are not available',
  async ({ edition, given }) => {
    const { readChanges } = setup(given);

    const result = await readChanges({ limit: 10 }, edition);

    expect(result).toStrictEqual({ kind: 'not_available' });
  },
);

test('DC-43 a change names the version on each side, and none where the document was added or removed', async () => {
  const { readChanges } = setup([bothEditions, changeRows]);

  const result = await readChanges({ limit: 10 });

  expect(result).toStrictEqual({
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
  });
});

test('DC-43 DC-151 changes come at most 100 at a time, after the document given', async () => {
  const { readChanges, queries } = setup([
    bothEditions,
    { statement: /order by coalesce/, values: [DOCUMENT, 100] },
  ]);

  await readChanges({
    limit: 101,
    afterDocumentId: DOCUMENT,
  });

  expect(queries()).toHaveLength(2);
});

test('DC-44 metadata holds only the pairs of a document and a version live at the edition', async () => {
  const { readMetadata } = setup([
    liveDocuments(
      ref,
      [
        { documentId: 'd1', versionId: 'v1', title: 'One', labels: ['x'] },
        { documentId: 'd3', versionId: 'v2', title: 'Other', labels: [] },
      ],
      'v1',
      'v2',
    ),
  ]);

  const metadata = await readMetadata([
    { documentId: 'd1', versionId: 'v1' },
    { documentId: 'd2', versionId: 'v2' },
    { documentId: 'd4', versionId: 'v1' },
  ]);

  expect([...metadata]).toStrictEqual([
    ['d1', { versionId: 'v1', title: 'One', labels: ['x'] }],
  ]);
});

test('DC-156 metadata of 5,000 pairs is read, and of one more refused before anything is read', async () => {
  const { readMetadata, queries } = setup([liveDocuments(ref, [], 'v')]);

  const refused = readMetadata(makePairs(5001));
  await expect(refused).rejects.toThrow(RangeError);

  const read = await readMetadata(makePairs(5000));

  expect(read.size).toBe(0);
  expect(queries()).toHaveLength(1);
});

test('DC-44 metadata of no pair asks nothing', async () => {
  const { readMetadata, queries } = setup();

  const metadata = await readMetadata([]);

  expect(metadata.size).toBe(0);
  expect(queries()).toStrictEqual([]);
});
