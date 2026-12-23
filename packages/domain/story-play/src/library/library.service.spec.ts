// Specification: what a participant (SP-96, SP-99), the Storyteller (SP-53, SP-55) and a developer
// (SP-147) read of a Library, over documents held in memory.
// Specification: every read of a story's Libraries (SP-55, SP-62, SP-96). Document Collections reads
// scripted rows; what is stored is proved in the integration suites.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { Tx } from '@offscreen/db';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { LibraryService } from './library.service.js';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { LibraryRepository } from './library.repository.js';

type Parts = ConstructorParameters<typeof LibraryService>;

/** A version of a document: what the edition it began at wrote. */
interface Version {
  readonly id: string;
  readonly path: string;
  readonly from: number;
  /** Null when the version is a removal; undefined when its text cannot be read. */
  readonly text?: string | null;
}

const OWN = 'own-library';

const LORE = 'lore-library';

const STORY = 'story';

const ACTOR = { userId: 'participant' };

const NOTHING = { refused: 'not_found' };

const gone = { kind: 'not-available' } as const;

const settled = <T>(value: T) => Promise.resolve(value);

/** Two documents edited over three editions, a secret one, and one with no class. */
const LIBRARIES: Readonly<Record<string, readonly Version[]>> = {
  [OWN]: [
    { id: 'bell', path: 'notes/bell.md', from: 0, text: 'A bell.' },
    { id: 'bell', path: 'notes/bell.md', from: 2, text: '\nIt rings.\nTwice.' },
    { id: 'map', path: 'places/map.md', from: 1, text: 'The harbor.' },
    { id: 'map', path: 'places/map.md', from: 3, text: null },
    { id: 'secret', path: 'plan.md', from: 1, text: 'The twist.' },
    { id: 'unclassed', path: 'stray.md', from: 1, text: 'Unclassed.' },
    { id: 'torn', path: 'torn.md', from: 3 },
  ],
  [LORE]: [{ id: 'tides', path: 'tides.md', from: 0, text: 'Low at noon.' }],
};

const versionIdOf = ({ id, from }: Version) => `${id}@${String(from)}`;

/** The document's version live at the edition. */
const liveAt = (library: string, edition: number) => {
  const live = new Map<string, Version>();
  for (const version of LIBRARIES[library] ?? []) {
    if (version.from <= edition) {
      live.set(version.id, version);
    }
  }
  return [...live.values()]
    .filter(({ text }) => text !== null)
    .sort((a, b) => (a.path < b.path ? -1 : 1));
};

const summaryOf = (version: Version) => ({
  documentId: version.id,
  versionId: versionIdOf(version),
  path: version.path,
  title: version.id,
  mediaType: 'text/markdown',
  labels: [],
  utf8Bytes: 1,
  digest: `digest of ${versionIdOf(version)}`,
});

/** Pages of `size` documents, so that every read has to follow them. */
const pageOf = (documents: readonly Version[], after: string | undefined) => {
  const left = documents.filter(
    ({ path }) => after === undefined || path > after,
  );
  const page = left.slice(0, 2);
  const last = page.at(-1);
  return {
    kind: 'ok' as const,
    documents: page.map(summaryOf),
    ...(left.length > page.length && last && { nextAfterPath: last.path }),
  };
};

const reading: Parts[0] = {
  listDocumentsAt: (_tx, { ref, afterPath, maskedDocumentIds }) =>
    settled(
      ref.collectionId in LIBRARIES
        ? pageOf(
            liveAt(ref.collectionId, ref.edition).filter(
              ({ id }) => !new Set(maskedDocumentIds).has(id),
            ),
            afterPath,
          )
        : gone,
    ),
  listDocumentsByPathAt: (_tx, { ref, path, pathPrefix = '', afterPath }) =>
    settled(
      ref.collectionId in LIBRARIES
        ? pageOf(
            liveAt(ref.collectionId, ref.edition).filter(
              (d) =>
                d.path.startsWith(pathPrefix) &&
                (path === undefined || d.path === path),
            ),
            afterPath,
          )
        : gone,
    ),
  readDocumentAt: (_tx, { ref, documentId, versionId }) => {
    const found = liveAt(ref.collectionId, ref.edition).find(
      (d) => d.id === documentId && versionIdOf(d) === versionId,
    );
    return settled(
      typeof found?.text === 'string'
        ? {
            kind: 'ok',
            ...summaryOf(found),
            text: found.text,
            utf16Length: found.text.length,
          }
        : gone,
    );
  },
  // Newest first, one version a page.
  readDocumentHistory: (_tx, ref, documentId, { beforeEdition }) => {
    const versions = (LIBRARIES[ref.collectionId] ?? []).filter(
      ({ id, from, text }) =>
        id === documentId &&
        text !== null &&
        from <= ref.edition &&
        from < (beforeEdition ?? Infinity),
    );
    const newest = versions.at(-1);
    return settled(
      newest === undefined && beforeEdition === undefined
        ? gone
        : {
            kind: 'ok',
            versions: newest
              ? [
                  {
                    documentId,
                    versionId: versionIdOf(newest),
                    fromEdition: newest.from,
                    toEdition: null,
                    path: newest.path,
                    title: newest.id,
                  },
                ]
              : [],
            ...(newest &&
              versions.length > 1 && { nextBeforeEdition: newest.from }),
          },
    );
  },
  readEditionChanges: (_tx, { collectionId, edition }) =>
    settled(
      collectionId in LIBRARIES && edition > 0
        ? {
            kind: 'ok',
            changes: [
              {
                documentId: 'map',
                before: { versionId: 'map@1', path: 'places/map.md' },
                after: null,
              },
            ],
          }
        : gone,
    ),
};

const EDITIONS: Readonly<Record<number, number | null>> = { 1: 1, 2: 2, 3: 3 };

const records: Parts[2] = {
  findPassage: (_tx, storyId, number) => {
    const libraryEdition = EDITIONS[number];
    return settled(
      libraryEdition === undefined
        ? undefined
        : {
            storyId,
            number,
            title: 'A passage',
            textId: 'text',
            options: [],
            profileRevision: 1,
            libraryEdition,
            atHand: number === 3 ? ['torn.md'] : ['notes/bell.md', 'gone.md'],
            stepId: 'step',
            publishedAt: '2026-06-01T12:00:00Z',
          },
    );
  },
  listPassageEditions: () =>
    settled(
      Object.entries(EDITIONS).map(([number, edition]) => ({
        number: Number(number),
        edition,
      })),
    ),
  listOrdinary: (_tx, _library, ids) =>
    settled(new Set(ids.filter((id) => id === 'bell' || id === 'map'))),
  listSpoilers: () => settled(['secret']),
};

type Found = Awaited<ReturnType<Parts[1]['searchDocumentsAt']>>;

function readsOver(
  given: { found?: Found; libraryId?: string | undefined } = {},
) {
  const { db } = scriptedDatabase([]);
  const { found = { kind: 'ok', items: [] } } = given;
  const libraryId = 'libraryId' in given ? given.libraryId : OWN;
  const service = new LibraryService(
    reading,
    { searchDocumentsAt: () => settled(found) },
    records,
    {
      inTransaction: (work) => db.transaction(work),
      inSnapshot: (work) => db.transaction(work),
      mayRead: () => settled(true),
      readLibraryId: () => settled(libraryId),
    },
  );
  const inside = <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work);
  return { service, inside };
}

const { service } = readsOver();

const at = (passage: number, documentId = 'bell') => ({
  storyId: STORY,
  passage,
  documentId,
});

const scope = {
  own: { collectionId: OWN, edition: 2 },
  references: [{ collectionId: LORE, edition: 0, alias: 'Lore' }],
};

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
    next: 'places/map.md',
  });
  const rest = await service.listForParticipant(ACTOR, {
    ...at(2),
    cursor: 'places/map.md',
  });
  assert.ok('items' in rest);
  assert.deepEqual(
    [rest.items.map(({ path }) => path), rest.next],
    [['stray.md'], undefined],
  );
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
    await without.listForParticipant(ACTOR, at(2)),
    await lost.listForParticipant(ACTOR, at(2)),
    await lost.readForParticipant(ACTOR, at(2)),
    await lost.readHistory(ACTOR, at(2)),
  ]) {
    assert.deepEqual(answer, NOTHING);
  }
});

it("SP-55 the Storyteller lists its own Library at the step's base, spoilers included, and a reference by name", async () => {
  assert.deepEqual(await service.listDocuments(scope, {}), {
    entries: [
      { path: 'notes/bell.md', version: 'bell@2' },
      { path: 'places/map.md', version: 'map@1' },
    ],
    next: 'places/map.md',
  });
  assert.deepEqual(
    await service.listDocuments(scope, { cursor: 'places/map.md' }),
    {
      entries: [
        { path: 'plan.md', version: 'secret@1' },
        { path: 'stray.md', version: 'unclassed@1' },
      ],
    },
  );
  assert.deepEqual(
    await service.listDocuments(scope, { library: 'Lore', prefix: 'tid' }),
    { entries: [{ path: 'tides.md', version: 'tides@0' }] },
  );
});

it('SP-55 the Storyteller reads a document by path, at the base or at an earlier version', async () => {
  const path = 'notes/bell.md';
  assert.deepEqual(await service.readDocument(scope, { path }), {
    path,
    version: 'bell@2',
    text: '\nIt rings.\nTwice.',
  });
  assert.deepEqual(
    await service.readDocument(scope, { path, version: 'bell@0' }),
    { path, version: 'bell@0', text: 'A bell.' },
  );
  assert.deepEqual(await service.readVersions(scope, { path }), {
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
    service.readDocument(scope, { path: 'nowhere.md' }),
    service.readDocument(scope, { path: 'notes/bell.md', version: 'bell@9' }),
    service.readDocument(torn, { path: 'torn.md' }),
    service.readVersions(scope, { path: 'nowhere.md' }),
    service.listDocuments(lost, {}),
    service.readDocument(lost, { path: 'notes/bell.md' }),
  ]) {
    await assert.rejects(refused, /not-found/);
  }
});

it('SP-55 a search answers the matching line of each document, and says when it is incomplete', async () => {
  const hit = (id: string, line: number | null) => ({
    documentId: id,
    versionId: `${id}@${id === 'bell' ? '2' : '9'}`,
    path: `${id}.md`,
    line,
  });
  const items = [hit('bell', 3), hit('bell', null), hit('map', 1)];
  const searching = readsOver({ found: { kind: 'ok', items } }).service;
  assert.deepEqual(await searching.searchDocuments(scope, { query: 'bell' }), {
    matches: [
      { path: 'bell.md', version: 'bell@2', line: 3, excerpt: 'Twice.' },
      { path: 'bell.md', version: 'bell@2', line: null, excerpt: 'It rings.' },
      { path: 'map.md', version: 'map@9', line: 1, excerpt: '' },
    ],
  });
  const stopped = readsOver({
    found: { kind: 'ok', items: [], incomplete: true },
  }).service;
  assert.deepEqual(await stopped.searchDocuments(scope, { query: 'bell' }), {
    matches: [],
    incomplete: true,
  });
  const refusing = readsOver({ found: { kind: 'invalid-cursor' } }).service;
  await assert.rejects(
    refusing.searchDocuments(scope, { query: 'bell' }),
    /invalid-cursor/,
  );
});

it('SP-53 the documents at hand are read as of their passage; one that is gone is left out', async () => {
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
    content.search,
    new LibraryRepository(),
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

it('SP-55 a call naming a Library the step does not have is refused before anything is read', async () => {
  const { service, statements } = libraryOver();
  const scope = {
    own: { collectionId: LIBRARY, edition: 3 },
    references: [{ collectionId: 'other', edition: 1, alias: 'Lore' }],
  };
  await assert.rejects(
    service.listDocuments(scope, { library: 'nowhere' }),
    /unknown-library/,
  );
  assert.ok(statements.every((s) => !s.text.startsWith('select')));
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
  assert.ok(statements.every((s) => !s.text.startsWith('select')));
});
