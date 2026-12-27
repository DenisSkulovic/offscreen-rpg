// Specification: what the Storyteller's tools are answered of a story's Libraries, as of the step's
// base (SP-55), over documents held in memory.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import {
  classes,
  LORE,
  OWN,
  reading,
  records,
  settled,
} from '../../test/fixtures/library-reading.js';
import { DocumentClassRepository } from './document-class.repository.js';
import { LibraryRepository } from './library.repository.js';
import { LibraryService } from './library.service.js';
import { StorytellerLibraryService } from './storyteller-library.service.js';

type Search = ConstructorParameters<typeof StorytellerLibraryService>[1];

type Found = Awaited<ReturnType<Search['searchDocumentsAt']>>;

/** The service over the documents in memory and a database that only opens snapshots. */
function storytellerOver(found: Found = { kind: 'ok', items: [] }) {
  const { db } = scriptedDatabase([]);
  const access = {
    inTransaction: db.transaction.bind(db),
    inSnapshot: db.transaction.bind(db),
    mayRead: () => settled(true),
    readLibraryId: () => settled(OWN),
  };
  return new StorytellerLibraryService(
    reading,
    { searchDocumentsAt: () => settled(found) },
    new LibraryService(reading, records, classes, access),
    access,
  );
}

const storyteller = storytellerOver();

const scope = {
  own: { collectionId: OWN, edition: 2 },
  references: [{ collectionId: LORE, edition: 0, alias: 'Lore' }],
};

it("SP-55 the Storyteller lists its own Library at the step's base, spoilers included, and a reference by name", async () => {
  assert.deepEqual(await storyteller.listDocuments(scope, {}), {
    entries: [
      { path: 'notes/bell.md', version: 'bell@2' },
      { path: 'places/map.md', version: 'map@1' },
    ],
    next: 'places/map.md',
  });
  assert.deepEqual(
    await storyteller.listDocuments(scope, { cursor: 'places/map.md' }),
    {
      entries: [
        { path: 'plan.md', version: 'secret@1' },
        { path: 'stray.md', version: 'unclassed@1' },
      ],
    },
  );
  assert.deepEqual(
    await storyteller.listDocuments(scope, { library: 'Lore', prefix: 'tid' }),
    { entries: [{ path: 'tides.md', version: 'tides@0' }] },
  );
});

it('SP-55 the Storyteller reads a document by path, at the base or at an earlier version', async () => {
  const path = 'notes/bell.md';
  assert.deepEqual(await storyteller.readDocument(scope, { path }), {
    path,
    version: 'bell@2',
    text: '\nIt rings.\nTwice.',
  });
  assert.deepEqual(
    await storyteller.readDocument(scope, { path, version: 'bell@0' }),
    { path, version: 'bell@0', text: 'A bell.' },
  );
  assert.deepEqual(await storyteller.readVersions(scope, { path }), {
    versions: [
      { version: 'bell@0', fromEdition: 0, path, title: 'bell' },
      { version: 'bell@2', fromEdition: 2, path, title: 'bell' },
    ],
  });
});

it('SP-55 a path, a version or an edition that is not there is refused to the Storyteller', async () => {
  const lost = { ...scope, own: { collectionId: 'lost', edition: 1 } };
  const torn = { ...scope, own: { collectionId: OWN, edition: 3 } };
  for (const refused of [
    storyteller.readDocument(scope, { path: 'nowhere.md' }),
    storyteller.readDocument(scope, {
      path: 'notes/bell.md',
      version: 'bell@9',
    }),
    storyteller.readDocument(torn, { path: 'torn.md' }),
    storyteller.readVersions(scope, { path: 'nowhere.md' }),
    storyteller.listDocuments(lost, {}),
    storyteller.readDocument(lost, { path: 'notes/bell.md' }),
  ]) {
    await assert.rejects(refused, /not-found/);
  }
});

it('SP-55 SP-56 a search answers each match as the search found it, and says when it is incomplete', async () => {
  const hit = (id: string, line: number | null, excerpt: string) => ({
    documentId: id,
    versionId: `${id}@${id === 'bell' ? '2' : '9'}`,
    path: `${id}.md`,
    line,
    excerpt,
  });
  // None of these words is in the documents: a search that read them again would answer others.
  const items = [
    hit('bell', 3, 'Found.'),
    hit('bell', null, 'Its lead.'),
    hit('map', 1, 'Gone.'),
  ];
  const searching = storytellerOver({ kind: 'ok', items });
  assert.deepEqual(await searching.searchDocuments(scope, { query: 'bell' }), {
    matches: [
      { path: 'bell.md', version: 'bell@2', line: 3, excerpt: 'Found.' },
      { path: 'bell.md', version: 'bell@2', line: null, excerpt: 'Its lead.' },
      { path: 'map.md', version: 'map@9', line: 1, excerpt: 'Gone.' },
    ],
  });
  const stopped = storytellerOver({
    kind: 'ok',
    items: [],
    incomplete: true,
  });
  assert.deepEqual(await stopped.searchDocuments(scope, { query: 'bell' }), {
    matches: [],
    incomplete: true,
  });
  const refusing = storytellerOver({ kind: 'invalid_cursor' });
  await assert.rejects(
    refusing.searchDocuments(scope, { query: 'bell' }),
    /invalid_cursor/,
  );
});

const content = createDocumentCollectionServices();

const LIBRARY = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';

it('SP-55 a call naming a Library the step does not have is refused before anything is read', async () => {
  const { db, statements } = scriptedDatabase([]);
  const access = {
    inTransaction: db.transaction.bind(db),
    inSnapshot: db.transaction.bind(db),
    mayRead: () => settled(true),
    readLibraryId: () => settled(LIBRARY),
  };
  const scripted = new StorytellerLibraryService(
    content.reading,
    content.search,
    new LibraryService(
      content.reading,
      new LibraryRepository(),
      new DocumentClassRepository(),
      access,
    ),
    access,
  );
  const scope = {
    own: { collectionId: LIBRARY, edition: 3 },
    references: [{ collectionId: 'other', edition: 1, alias: 'Lore' }],
  };
  await assert.rejects(
    scripted.listDocuments(scope, { library: 'nowhere' }),
    /unknown-library/,
  );
  assert.ok(statements.every((s) => !/^\s*select/i.test(s.text)));
});
