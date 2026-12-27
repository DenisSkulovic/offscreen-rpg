// Specification: what the Library tools are answered of the Libraries of their scope (LIB-18 to
// LIB-24, LIB-26), over documents held in memory.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { MANY_EDITION, OWN, reading } from '../../test/fixtures/editions.js';
import { LibraryReadingService } from '../reading/library-reading.service.js';
import { LibraryToolsService } from './library-tools.service.js';

type Search = ConstructorParameters<typeof LibraryToolsService>[1];

type Found = Awaited<ReturnType<Search['searchDocumentsAt']>>;

const settled = <T>(value: T) => Promise.resolve(value);

const snapshotOver = (
  { db }: Pick<ReturnType<typeof scriptedDatabase>, 'db'> = scriptedDatabase(
    [],
  ),
) => ({
  inSnapshot: <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work),
});

/** The service over the documents in memory and a database that only opens snapshots. */
function toolsOver(found: Found = { kind: 'ok', items: [] }) {
  return new LibraryToolsService(
    reading,
    { searchDocumentsAt: () => settled(found) },
    new LibraryReadingService(reading),
    snapshotOver(),
  );
}

const tools = toolsOver();

const scope = {
  own: { collectionId: OWN, edition: 2 },
  references: [{ collectionId: 'other', edition: 0, alias: 'Lore' }],
};

it('LIB-19 LIB-20 the own Library is listed at the edition of the scope, and a reference by name', async () => {
  assert.deepEqual(await tools.listDocuments(scope, {}), {
    entries: [
      { path: 'notes/bell.md', version: 'bell@2' },
      { path: 'places/map.md', version: 'map@1' },
      { path: 'plan.md', version: 'plan@1' },
    ],
  });
  assert.deepEqual(
    await tools.listDocuments(scope, { cursor: 'places/map.md' }),
    { entries: [{ path: 'plan.md', version: 'plan@1' }] },
  );
  assert.deepEqual(
    await tools.listDocuments(scope, { library: 'Lore', prefix: 'tid' }),
    { entries: [{ path: 'tides.md', version: 'tides@0' }] },
  );
});

it('LIB-20 a list holds at most 50 documents and names the path to go on from', async () => {
  const many = { own: MANY_EDITION, references: [] };

  const first = await tools.listDocuments(many, {});

  assert.equal(first.entries.length, 50);
  assert.equal(first.next, 'notes/149.md');
});

it('LIB-21 LIB-22 a document is read by path, at the edition or at an earlier version', async () => {
  const path = 'notes/bell.md';
  assert.deepEqual(await tools.readDocument(scope, { path }), {
    path,
    version: 'bell@2',
    text: 'It rings.',
  });
  assert.deepEqual(
    await tools.readDocument(scope, { path, version: 'bell@0' }),
    { path, version: 'bell@0', text: 'A bell.' },
  );
  assert.deepEqual(await tools.readVersions(scope, { path }), {
    versions: [
      { version: 'bell@0', fromEdition: 0, path, title: 'bell' },
      { version: 'bell@2', fromEdition: 2, path, title: 'bell' },
    ],
  });
});

it('LIB-23 LIB-26 a path, a version or an edition that is not there is refused, saying what to do', async () => {
  const lost = { ...scope, own: { collectionId: 'lost', edition: 1 } };
  const torn = { ...scope, own: { collectionId: OWN, edition: 3 } };
  for (const refused of [
    tools.readDocument(scope, { path: 'nowhere.md' }),
    tools.readDocument(scope, { path: 'notes/bell.md', version: 'bell@9' }),
    tools.readDocument(torn, { path: 'torn.md' }),
    tools.readVersions(scope, { path: 'nowhere.md' }),
    tools.listDocuments(lost, {}),
    tools.readDocument(lost, { path: 'notes/bell.md' }),
  ]) {
    await assert.rejects(refused, {
      code: 'not-found',
      detail:
        'There is nothing there; take a path or version that a listing or search gives.',
    });
  }
});

it('LIB-24 a search answers each match as the search found it, and says when it is incomplete', async () => {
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
  const searching = toolsOver({ kind: 'ok', items });
  assert.deepEqual(await searching.searchDocuments(scope, { query: 'bell' }), {
    matches: [
      { path: 'bell.md', version: 'bell@2', line: 3, excerpt: 'Found.' },
      { path: 'bell.md', version: 'bell@2', line: null, excerpt: 'Its lead.' },
      { path: 'map.md', version: 'map@9', line: 1, excerpt: 'Gone.' },
    ],
  });
  const stopped = toolsOver({
    kind: 'ok',
    items: [],
    incomplete: true,
  });
  assert.deepEqual(await stopped.searchDocuments(scope, { query: 'bell' }), {
    matches: [],
    incomplete: true,
  });
  const refusing = toolsOver({ kind: 'invalid_cursor' });
  await assert.rejects(
    refusing.searchDocuments(scope, { query: 'bell' }),
    /invalid_cursor/,
  );
});

const content = createDocumentCollectionServices();

const LIBRARY = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';

it('LIB-18 a call naming a Library outside its scope is refused before anything is read', async () => {
  const { db, statements } = scriptedDatabase([]);
  const scripted = new LibraryToolsService(
    content.reading,
    content.search,
    new LibraryReadingService(content.reading),
    snapshotOver({ db }),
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
