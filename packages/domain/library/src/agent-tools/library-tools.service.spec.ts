// Specification: what the Library tools are answered of the Libraries of their scope (LIB-18 to
// LIB-24, LIB-26, LIB-45, LIB-59), over documents held in memory.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { MemoryLibraryReading } from '@offscreen/library/testing';
import { z } from 'zod';
import { MANY_EDITION, OWN, reading } from '../../test/fixtures/editions.js';
import { LibraryReadingService } from '../reading/library-reading.service.js';
import { createLibraryTools } from './library-tools.module.js';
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
      { path: 'notes/bell.md' },
      { path: 'places/map.md' },
      { path: 'plan.md' },
    ],
  });
  assert.deepEqual(
    await tools.listDocuments(scope, { cursor: 'places/map.md' }),
    { entries: [{ path: 'plan.md' }] },
  );
  assert.deepEqual(
    await tools.listDocuments(scope, { library: 'Lore', prefix: 'tid' }),
    { entries: [{ path: 'tides.md' }] },
  );
});

it('LIB-20 a list holds at most 50 documents and names the path to go on from', async () => {
  const many = { own: MANY_EDITION, references: [] };

  const first = await tools.listDocuments(many, {});

  assert.equal(first.entries.length, 50);
  assert.equal(first.next, 'notes/149.md');
});

it('LIB-21 LIB-22 a document is read by path, at the edition or at the version that began at an edition of its history', async () => {
  const path = 'notes/bell.md';
  assert.deepEqual(await tools.readDocument(scope, { path }), {
    path,
    text: 'It rings.',
  });
  assert.deepEqual(await tools.readDocument(scope, { path, fromEdition: 0 }), {
    path,
    text: 'A bell.',
  });
  assert.deepEqual(await tools.readVersions(scope, { path }), {
    versions: [
      { fromEdition: 2, path, title: 'bell' },
      { fromEdition: 0, path, title: 'bell' },
    ],
  });
});

it('LIB-23 an edition at which the document did not change, or after that of the scope, is not found, never the nearest one', async () => {
  const path = 'notes/bell.md';
  const earlier = { own: { collectionId: OWN, edition: 1 }, references: [] };
  for (const refused of [
    // Between the two versions, and after the newest.
    tools.readDocument(scope, { path, fromEdition: 1 }),
    tools.readDocument(scope, { path, fromEdition: 3 }),
    // A version that begins after the edition of the scope.
    tools.readDocument(earlier, { path, fromEdition: 2 }),
  ]) {
    await assert.rejects(refused, { code: 'not-found' });
  }
});

/** One Library whose ids are these, as a database would make them anew for each. */
function twin(ids: 'first' | 'second') {
  const id = (name: string) => `${ids}-${name}-document`;
  const library = new MemoryLibraryReading({
    own: [
      { id: id('bell'), path: 'bell.md', from: 1, text: 'A bell.' },
      { id: id('bell'), path: 'bell.md', from: 2, text: 'It rings.' },
    ].map((version) => ({
      ...version,
      versionId: `${ids}-version-${String(version.from)}`,
      title: 'Bell',
    })),
  });
  const found: Found = {
    kind: 'ok',
    items: [
      {
        documentId: id('bell'),
        versionId: `${ids}-version-2`,
        path: 'bell.md',
        line: 1,
        excerpt: 'It rings.',
      },
    ],
  };
  return new LibraryToolsService(
    library,
    { searchDocumentsAt: () => settled(found) },
    new LibraryReadingService(library),
    snapshotOver(),
  );
}

it('LIB-59 two Libraries with equal content and other ids give equal answers, none with an id', async () => {
  const over = { own: { collectionId: 'own', edition: 2 }, references: [] };
  const answers = async (tools: LibraryToolsService) => [
    await tools.listDocuments(over, {}),
    await tools.searchDocuments(over, { query: 'rings' }),
    await tools.readDocument(over, { path: 'bell.md' }),
    await tools.readDocument(over, { path: 'bell.md', fromEdition: 1 }),
    await tools.readVersions(over, { path: 'bell.md' }),
  ];
  const first = await answers(twin('first'));

  assert.deepEqual(first, await answers(twin('second')));
  assert.doesNotMatch(JSON.stringify(first), /first-|versionId|documentId/);
});

it('LIB-23 LIB-26 a path or an edition that is not there is refused, saying what to do', async () => {
  const lost = { ...scope, own: { collectionId: 'lost', edition: 1 } };
  const torn = { ...scope, own: { collectionId: OWN, edition: 3 } };
  for (const refused of [
    tools.readDocument(scope, { path: 'nowhere.md' }),
    tools.readDocument(scope, { path: 'notes/bell.md', fromEdition: 9 }),
    tools.readDocument(torn, { path: 'torn.md' }),
    tools.readVersions(scope, { path: 'nowhere.md' }),
    tools.listDocuments(lost, {}),
    tools.readDocument(lost, { path: 'notes/bell.md' }),
  ]) {
    await assert.rejects(refused, {
      code: 'not-found',
      detail:
        'There is nothing there; take a path that a listing or search gives, or an edition that library_history gives for that path.',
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
      { path: 'bell.md', line: 3, excerpt: 'Found.' },
      { path: 'bell.md', line: null, excerpt: 'Its lead.' },
      { path: 'map.md', line: 1, excerpt: 'Gone.' },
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

/** The bytes an answer may have (LIB-45). */
const ANSWER_BYTES = 32 * 1024;

/** A path of the longest allowed length, 320 units, in a script of three bytes a letter. */
const longPath = (n: number) =>
  `${`${'\u754c'.repeat(30)}/`.repeat(10)}${String(1000 + n)}`.padEnd(
    320,
    '\u754c',
  );

/** One tool as an agent calls it, so that its output limit holds (LIB-45). */
async function called(
  name: string,
  library: MemoryLibraryReading,
  found: Found = { kind: 'ok', items: [] },
) {
  const own = { collectionId: 'long', edition: 2000 };
  const bindings = await Promise.all(
    createLibraryTools(
      library,
      { searchDocumentsAt: () => settled(found) },
      new LibraryReadingService(library),
      snapshotOver(),
    ).map((tool) => tool.bind({ own, references: [] })),
  );
  const binding = bindings.flat().find((b) => b.name === name);
  assert.ok(binding);
  return async (input: object) => {
    const { outcome } = await binding.invoke(input, {
      effectKey: 'turn:e0',
      signal: new AbortController().signal,
    });
    assert.ok(outcome.kind === 'ok', JSON.stringify(outcome));
    assert.ok(
      Buffer.byteLength(JSON.stringify(outcome.output)) <= ANSWER_BYTES,
    );
    return outcome.output;
  };
}

const answered = z.object({
  entries: z.array(z.object({ path: z.string() })).optional(),
  versions: z.array(z.object({ fromEdition: z.number() })).optional(),
  next: z.string().optional(),
});

/** Every page of a tool's answers, following `next`. */
async function pagesOf(
  call: Awaited<ReturnType<typeof called>>,
  input: object,
) {
  const pages: z.infer<typeof answered>[] = [];
  let cursor: string | undefined;
  do {
    const page = answered.parse(
      await call({ ...input, ...(cursor === undefined ? {} : { cursor }) }),
    );
    pages.push(page);
    cursor = page.next;
  } while (cursor !== undefined && pages.length < 2000);
  return pages;
}

/** One document with this many versions, each at its own edition. */
const revised = (count: number, path: string, id = 'log') =>
  new MemoryLibraryReading({
    long: Array.from({ length: count }, (_, n) => ({
      id,
      path,
      from: n + 1,
      text: `Version ${String(n + 1)}.`,
    })),
  });

it('LIB-22 LIB-45 a history of 1,000 versions is given page by page, newest first, each version once', async () => {
  const library = revised(1000, 'log.md');
  const pages = await pagesOf(await called('library_history', library), {
    path: 'log.md',
  });

  assert.deepEqual(
    pages.flatMap((p) => p.versions?.map((v) => v.fromEdition) ?? []),
    Array.from({ length: 1000 }, (_, n) => 1000 - n),
  );
  const [first] = pages;
  assert.equal(first?.versions?.length, 50);
  assert.equal(first.next, '951');
});

it('LIB-22 an earlier version named from any page is read, and one that is not there is refused', async () => {
  const read = await called('library_read', revised(1000, 'log.md'));

  assert.deepEqual(await read({ path: 'log.md', fromEdition: 3 }), {
    path: 'log.md',
    text: 'Version 3.',
  });
  await assert.rejects(
    toolsOver().readDocument(scope, {
      path: 'notes/bell.md',
      fromEdition: 9,
    }),
    { code: 'not-found' },
  );
});

it('LIB-22 a cursor of a history that is no edition number is refused, saying what to do', async () => {
  for (const cursor of ['bell@0', '', '0', '1e3', '99999999999999999999']) {
    await assert.rejects(
      tools.readVersions(scope, { path: 'notes/bell.md', cursor }),
      { code: 'invalid_cursor', detail: 'Start again without a cursor.' },
      cursor,
    );
  }
});

it('LIB-45 a history with the longest paths and titles is given in smaller pages, each version once', async () => {
  const path = longPath(0);
  const library = revised(120, path, '\u0001'.repeat(200));
  const pages = await pagesOf(await called('library_history', library), {
    path,
  });

  const [first] = pages;
  assert.ok(first?.versions && first.versions.length < 50);
  assert.deepEqual(
    pages.flatMap((p) => p.versions?.map((v) => v.fromEdition) ?? []),
    Array.from({ length: 120 }, (_, n) => 120 - n),
  );
});

it('LIB-20 LIB-45 a list of the longest paths is given in smaller pages, each document once', async () => {
  const paths = Array.from({ length: 80 }, (_, n) => longPath(n));
  const library = new MemoryLibraryReading({
    long: paths.map((path, n) => ({
      id: `d${String(n)}`,
      versionId: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c',
      path,
      from: 1,
      text: 'A note.',
    })),
  });
  const pages = await pagesOf(await called('library_list', library), {});

  const [first] = pages;
  assert.ok(first?.entries && first.entries.length < 50);
  assert.deepEqual(
    pages.flatMap((p) => p.entries?.map((e) => e.path) ?? []),
    paths,
  );
});

it('LIB-24 LIB-45 a search of the longest paths and excerpts gives the first matches that fit and says it is incomplete', async () => {
  const items = Array.from({ length: 20 }, (_, n) => ({
    documentId: `d${String(n)}`,
    versionId: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c',
    path: longPath(n),
    line: 1,
    excerpt: '\u0001'.repeat(200),
  }));
  const search = await called('library_search', revised(1, 'log.md'), {
    kind: 'ok',
    items,
  });

  const output = z
    .strictObject({
      matches: z.array(z.object({ path: z.string() })),
      incomplete: z.literal(true),
    })
    .parse(await search({ query: 'note' }));

  assert.ok(output.matches.length > 0 && output.matches.length < 20);
  assert.deepEqual(
    output.matches.map((m) => m.path),
    items.slice(0, output.matches.length).map((i) => i.path),
  );
});
