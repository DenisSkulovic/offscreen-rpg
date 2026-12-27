// Specification: what a participant (SP-96, SP-99), a briefing (SP-53) and a developer
// (SP-147) read of a Library, over documents held in memory.
// Specification: a participant's and the plain reads of a story's Libraries (SP-62, SP-96). Document Collections reads
// scripted rows; what is stored is proved in the integration suites.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { LibraryService } from './library.service.js';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { DocumentClassRepository } from './document-class.repository.js';
import { LibraryRepository } from './library.repository.js';
import {
  classes,
  OWN,
  reading,
  records,
  settled,
  STORY,
} from '../../test/fixtures/library-reading.js';

const ACTOR = { userId: 'participant' };

const NOTHING = { refused: 'not_found' };

function readsOver(given: { libraryId?: string | undefined } = {}) {
  const { db } = scriptedDatabase([]);
  const libraryId = 'libraryId' in given ? given.libraryId : OWN;
  const service = new LibraryService(reading, records, classes, {
    inTransaction: (work) => db.transaction(work),
    inSnapshot: (work) => db.transaction(work),
    mayRead: () => settled(true),
    readLibraryId: () => settled(libraryId),
  });
  const inside = <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work);
  return { service, inside };
}

const { service } = readsOver();

const at = (passage: number, documentId = 'bell') => ({
  storyId: STORY,
  passage,
  documentId,
});

it('SP-96 the list of a passage holds its edition, page by page, without a spoiler-sensitive document', async () => {
  const first = await service.listForParticipant(ACTOR, at(2));
  assert.deepEqual(first, {
    items: [
      {
        documentId: 'bell',
        path: 'notes/bell.md',
        versionId: 'bell@2',
        atHand: true,
      },
      {
        documentId: 'map',
        path: 'places/map.md',
        versionId: 'map@1',
        atHand: false,
      },
    ],
    next: 'map',
  });
  const rest = await service.listForParticipant(ACTOR, {
    ...at(2),
    cursor: 'map',
  });
  assert.ok('items' in rest);
  assert.deepEqual(
    [rest.items.map(({ path }) => path), rest.next],
    [['stray.md'], undefined],
  );
});

it.fails(
  'SP-304 a document without a class is left out of the list',
  async () => {
    const listed = await service.listForParticipant(ACTOR, {
      ...at(2),
      cursor: 'map',
    });
    assert.ok('items' in listed);
    assert.deepEqual(listed.items, []);
  },
);

it('SP-305 a cursor from another passage goes on after its document as it stands at this one', async () => {
  const rest = await service.listForParticipant(ACTOR, {
    ...at(3),
    cursor: 'bell',
  });
  assert.ok('items' in rest);
  assert.deepEqual(
    rest.items.map(({ path }) => path),
    ['stray.md', 'torn.md'],
  );
});

it('SP-306 a cursor of no document the list shows is refused alike, a withheld one included', async () => {
  for (const [passage, cursor] of [
    [2, 'places/map.md'],
    [2, 'nobody'],
    [2, 'tides'],
    [2, 'secret'],
    [2, 'torn'],
    [3, 'map'],
  ] as const) {
    assert.deepEqual(
      await service.listForParticipant(ACTOR, { ...at(passage), cursor }),
      { refused: 'invalid_request' },
      cursor,
    );
  }
});

it('SP-96 a document is read at the version of the passage, or at an earlier one that is named', async () => {
  assert.deepEqual(await service.readForParticipant(ACTOR, at(2)), {
    documentId: 'bell',
    path: 'notes/bell.md',
    versionId: 'bell@2',
    text: '\nIt rings.\nTwice.',
    content: 'present',
  });
  const earlier = await service.readForParticipant(ACTOR, {
    ...at(2),
    versionId: 'bell@0',
  });
  assert.ok('text' in earlier);
  assert.equal(earlier.text, 'A bell.');
});

it('SP-96 nothing later than the passage, spoiler-sensitive or without a class is read by id', async () => {
  for (const answer of [
    await service.readForParticipant(ACTOR, {
      ...at(1),
      versionId: 'bell@2',
    }),
    await service.readForParticipant(ACTOR, at(2, 'secret')),
    await service.readForParticipant(ACTOR, at(2, 'unclassed')),
    await service.readHistory(ACTOR, at(2, 'secret')),
    await service.readHistory(ACTOR, at(2, 'unclassed')),
  ]) {
    assert.deepEqual(answer, NOTHING);
  }
});

it('SP-96 a history goes up to the passage and names the passage each version came with', async () => {
  assert.deepEqual(await service.readHistory(ACTOR, at(3)), [
    { versionId: 'bell@0', passage: 1 },
    { versionId: 'bell@2', passage: 2 },
  ]);
  assert.deepEqual(await service.readHistory(ACTOR, at(1)), [
    { versionId: 'bell@0', passage: 1 },
  ]);
});

it('SP-99 a passage or a Library that is not there is answered as not found', async () => {
  const without = readsOver({ libraryId: undefined }).service;
  const lost = readsOver({ libraryId: 'lost' }).service;
  for (const answer of [
    await service.listForParticipant(ACTOR, at(9)),
    await service.listForParticipant(ACTOR, { ...at(9), cursor: 'map' }),
    await without.listForParticipant(ACTOR, at(2)),
    await lost.listForParticipant(ACTOR, at(2)),
    await lost.readForParticipant(ACTOR, at(2)),
    await lost.readHistory(ACTOR, at(2)),
  ]) {
    assert.deepEqual(answer, NOTHING);
  }
});

it('SP-278 the documents at hand are read as of their passage; one that is gone is left out', async () => {
  assert.deepEqual(await service.readAtHand(STORY, 1), [
    { path: 'notes/bell.md', text: 'A bell.' },
  ]);
  assert.deepEqual(await service.readAtHand(STORY, 9), []);
  await assert.rejects(
    service.readAtHand(STORY, 3),
    /document at hand torn\.md cannot be read/,
  );
});

it("SP-147 a developer reads an edition's changes; an edition that is not there has none", async () => {
  const { inside } = readsOver();
  const changesAt = (edition: number) =>
    inside((tx) => service.readChanges(tx, { collectionId: OWN, edition }));
  assert.deepEqual(await changesAt(3), {
    items: [
      {
        documentId: 'map',
        kind: 'removed',
        before: 'places/map.md',
        after: null,
      },
    ],
  });
  assert.equal(await changesAt(0), undefined);
});

const content = createDocumentCollectionServices();

const LIBRARY = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';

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

const edition = (exists: boolean): ExpectedStatement => ({
  statement: 'from "collection_edition"',
  values: [LIBRARY, 3],
  answer: exists ? [{ edition: 3 }] : [],
});

/** The service over a scripted database; the story is readable as `mayRead` says. */
function libraryOver(script: ExpectedStatement[] = [], mayRead = true) {
  const { db, statements } = scriptedDatabase(script);
  const service = new LibraryService(
    content.reading,
    new LibraryRepository(),
    new DocumentClassRepository(),
    {
      inTransaction: (work) => db.transaction(work),
      inSnapshot: (work) => db.transaction(work),
      mayRead: () => Promise.resolve(mayRead),
      readLibraryId: () => Promise.resolve(LIBRARY),
    },
  );
  return { service, db, statements };
}

const read = (script: ExpectedStatement[]) => {
  const { service, db } = libraryOver(script);
  return db.transaction((tx) =>
    service.listLive(tx, { collectionId: LIBRARY, edition: 3 }),
  );
};

it('SP-62 the documents of every page are known, each once, by path', async () => {
  const live = await read([
    edition(true),
    {
      statement: /"path" > \$\d+/,
      values: [LIBRARY, pathOf(PAGE - 1)],
      answer: documents(PAGE, 2),
    },
    {
      statement: 'from "collection_document_version"',
      values: [LIBRARY],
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

it('SP-62 a Library whose edition is gone is an error, never an empty Library', async () => {
  await assert.rejects(read([edition(false)]), /Library edition is missing/);
});

it('SP-99 SP-96 a person who may not read the story finds none of its Library', async () => {
  const { service, statements } = libraryOver([], false);
  const actor = { userId: 'stranger' };
  const at = { storyId: 'story', passage: 1, documentId: 'document' };
  for (const answer of [
    await service.listForParticipant(actor, at),
    await service.readForParticipant(actor, at),
    await service.readHistory(actor, at),
  ]) {
    assert.deepEqual(answer, { refused: 'not_found' });
  }
  assert.ok(statements.every((s) => !/^\s*select/i.test(s.text)));
});
