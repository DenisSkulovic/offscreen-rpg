// Specification: what a Library holds as of an edition (LIB-1, LIB-4 to LIB-13, LIB-15, LIB-46), over
// documents held in memory and, for the read of all live documents, over Document Collections.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { MemoryLibraryReading } from '@offscreen/library/testing';
import { MANY_EDITION, own, reading } from '../../test/fixtures/editions.js';
import { LibraryReadingService } from './library-reading.service.js';

const library = new LibraryReadingService(reading);

const inside = <T>(work: (tx: Tx) => Promise<T>) =>
  scriptedDatabase([]).db.transaction(work);

const list = (edition: number, cursor?: string) =>
  inside((tx) => library.listPage(tx, own(edition), cursor));

const read = (edition: number, documentId: string, versionId?: string) =>
  inside((tx) => library.readVersion(tx, own(edition), documentId, versionId));

const textAt = (edition: number, path: string) =>
  inside((tx) => library.readText(tx, own(edition), path));

const pathsOf = async (page: ReturnType<typeof list>) => {
  const answered = await page;
  assert.equal(answered.kind, 'ok');
  return answered.documents.map((d) => d.path);
};

it('LIB-1 an edition holds what was saved by it, and nothing removed by then', async () => {
  assert.deepEqual(await pathsOf(list(0)), ['notes/bell.md']);
  assert.ok((await pathsOf(list(2))).includes('places/map.md'));
  assert.ok(!(await pathsOf(list(3))).includes('places/map.md'));
  assert.equal(await textAt(1, 'notes/bell.md'), 'A bell.');
});

it('LIB-4 LIB-15 documents are listed by path, at most 50 a page, with the cursor to go on from', async () => {
  assert.deepEqual(await list(0), {
    kind: 'ok',
    documents: [
      { documentId: 'bell', path: 'notes/bell.md', versionId: 'bell@0' },
    ],
  });
  const first = await inside((tx) => library.listPage(tx, MANY_EDITION));
  assert.ok(first.kind === 'ok');
  assert.equal(first.documents.length, 50);
  assert.equal(first.next, 'd149');
  const rest = await inside((tx) =>
    library.listPage(tx, MANY_EDITION, first.next),
  );
  assert.ok(rest.kind === 'ok');
  assert.deepEqual(
    [rest.documents.map((d) => d.path), rest.next],
    [['notes/150.md'], undefined],
  );
});

it('LIB-5 a cursor from another edition goes on after its document as it stands at this one', async () => {
  assert.deepEqual(await pathsOf(list(3, 'bell')), ['plan.md', 'torn.md']);
});

it('LIB-6 a cursor of no document the list shows is answered alike', async () => {
  for (const [edition, cursor] of [
    [2, 'places/map.md'],
    [2, 'nobody'],
    [2, 'tides'],
    [2, 'torn'],
    [3, 'map'],
  ] as const) {
    assert.deepEqual(
      await list(edition, cursor),
      { kind: 'invalid_cursor' },
      cursor,
    );
  }
});

it('LIB-9 a document is read at the newest version of the edition, or at an earlier one that is named', async () => {
  assert.deepEqual(await read(2, 'bell'), {
    documentId: 'bell',
    path: 'notes/bell.md',
    versionId: 'bell@2',
    text: 'It rings.',
  });
  assert.equal((await read(2, 'bell', 'bell@0'))?.text, 'A bell.');
  assert.equal((await read(3, 'map'))?.text, 'The harbor.');
});

it('LIB-9 nothing that the Library did not hold by the edition is read by id', async () => {
  for (const answer of [
    await read(1, 'bell', 'bell@2'),
    await read(2, 'torn'),
    await read(2, 'tides'),
    await read(2, 'nobody'),
    await read(3, 'torn'),
  ]) {
    assert.equal(answer, undefined);
  }
});

it('LIB-10 the versions up to an edition are all given, oldest first, or none', async () => {
  const versions = (edition: number, documentId: string) =>
    inside((tx) => library.findEditionVersions(tx, own(edition), documentId));
  assert.deepEqual(
    (await versions(3, 'bell'))?.map((v) => v.versionId),
    ['bell@0', 'bell@2'],
  );
  assert.equal(await versions(2, 'torn'), undefined);
});

it('LIB-11 the document at an exact path is found, or none', async () => {
  const find = (path: string) =>
    inside((tx) => library.findDocument(tx, own(2), path));
  assert.equal((await find('notes/bell.md'))?.versionId, 'bell@2');
  assert.equal(await find('notes'), undefined);
});

it('LIB-12 no document and a text that cannot be read are answered apart', async () => {
  assert.equal(await textAt(2, 'notes/bell.md'), 'It rings.');
  assert.equal(await textAt(2, 'torn.md'), undefined);
  assert.equal(await textAt(3, 'torn.md'), null);
});

it('LIB-13 the changes of an edition are read without their text; an edition that is not there has none', async () => {
  const changesAt = (edition: number) =>
    inside((tx) => library.readChanges(tx, own(edition)));
  assert.deepEqual(await changesAt(3), {
    items: [
      {
        documentId: 'map',
        kind: 'removed',
        before: 'places/map.md',
        after: null,
      },
      { documentId: 'torn', kind: 'added', before: null, after: 'torn.md' },
    ],
  });
  assert.equal(await changesAt(0), undefined);
});

it('LIB-13 LIB-15 changes come at most 50 a page, and the next page starts after the last', async () => {
  const first = await inside((tx) => library.readChanges(tx, MANY_EDITION));
  assert.equal(first?.items.length, 50);
  assert.equal(first.next, 'd149');
  const rest = await inside((tx) =>
    library.readChanges(tx, MANY_EDITION, first.next),
  );
  assert.deepEqual(
    [rest?.items.map((c) => c.documentId), rest?.next],
    [['d150'], undefined],
  );
});

it('LIB-8 a page of an edition that is not there is not available', async () => {
  const lost = { collectionId: 'lost', edition: 1 };
  assert.deepEqual(await inside((tx) => library.listPage(tx, lost)), {
    kind: 'not_available',
  });
});

const COLLECTION = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';

/** The most documents one page of a collection holds. */
const PAGE = 100;

const pathOf = (n: number) => `notes/${String(n).padStart(4, '0')}.md`;

const documentRow = (n: number) => ({
  documentId: `document-${String(n)}`,
  versionId: `version-${String(n)}`,
  path: pathOf(n),
  title: 'Note',
  mediaType: 'text/markdown',
  labels: [],
  utf8Bytes: 4,
  digest: `digest-${String(n)}`,
});

const documents = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => documentRow(from + i));

const editionRow = (exists: boolean): ExpectedStatement => ({
  statement: 'from "collection_edition"',
  values: [COLLECTION, 3],
  answer: exists ? [{ edition: 3 }] : [],
});

const readLive = (script: ExpectedStatement[]) => {
  const scripted = new LibraryReadingService(
    createDocumentCollectionServices().reading,
  );
  return scriptedDatabase(script).db.transaction((tx) =>
    scripted.listLive(tx, { collectionId: COLLECTION, edition: 3 }),
  );
};

it('LIB-7 the documents of every page are known, each once, by path', async () => {
  const live = await readLive([
    editionRow(true),
    {
      statement: /"path" > \$\d+/,
      values: [COLLECTION, pathOf(PAGE - 1)],
      answer: documents(PAGE, 2),
    },
    {
      statement: 'from "collection_document_version"',
      values: [COLLECTION],
      times: 1,
      answer: documents(0, PAGE + 1),
    },
  ]);
  assert.equal(live.size, PAGE + 2);
  assert.deepEqual(live.get(pathOf(PAGE + 1)), {
    documentId: `document-${String(PAGE + 1)}`,
    versionId: `version-${String(PAGE + 1)}`,
    digest: `digest-${String(PAGE + 1)}`,
  });
});

it('LIB-8 a Library whose edition is gone is an error, never an empty Library', async () => {
  await assert.rejects(
    readLive([editionRow(false)]),
    /Library edition is missing/,
  );
});

/** The reads a read of the newest version makes, over a document with this many versions. */
async function readsOfNewest(count: number) {
  const made: string[] = [];
  const memory = new MemoryLibraryReading({
    long: Array.from({ length: count }, (_, n) => ({
      id: 'log',
      path: 'log.md',
      from: n + 1,
      text: `Version ${String(n + 1)}.`,
    })),
  });
  const counted = new LibraryReadingService({
    listDocumentsAt: (tx, request) => memory.listDocumentsAt(tx, request),
    listDocumentsByPathAt: (tx, request) =>
      memory.listDocumentsByPathAt(tx, request),
    readEditionChanges: (tx, ref, page) =>
      memory.readEditionChanges(tx, ref, page),
    readDocumentAt: (tx, request) => {
      made.push('text');
      return memory.readDocumentAt(tx, request);
    },
    readDocumentHistory: (tx, ref, documentId, options) => {
      made.push('history');
      return memory.readDocumentHistory(tx, ref, documentId, options);
    },
  });
  const read = await inside((tx) =>
    counted.readVersion(tx, { collectionId: 'long', edition: count }, 'log'),
  );
  assert.equal(read?.text, `Version ${String(count)}.`);
  return made;
}

it('LIB-46 the newest version is read with the same queries for 1 version and for 1,000', async () => {
  assert.deepEqual(await readsOfNewest(1000), await readsOfNewest(1));
});

it('LIB-9 LIB-21 the version that began at an edition is read, and none for another edition or a later one', async () => {
  const begun = (edition: number, asOf: number) =>
    inside((tx) => library.readBegunVersion(tx, own(asOf), 'bell', edition));

  assert.equal((await begun(0, 3))?.text, 'A bell.');
  assert.equal((await begun(2, 3))?.text, 'It rings.');
  assert.equal(await begun(1, 3), undefined);
  assert.equal(await begun(2, 1), undefined);
});
