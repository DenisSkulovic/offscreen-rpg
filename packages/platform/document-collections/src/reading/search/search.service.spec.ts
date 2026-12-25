import { expect, test, vi } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { CorruptContentError } from '@offscreen/text-versioning';
import {
  DRAGON_SCORES,
  DRAGONS,
  indexedSearch,
  makeHit,
  metadataSearch,
  scope,
  unindexedSearch,
} from '../../../test/fixtures/searches.js';
import {
  beginsOf,
  editionCheck,
  isolation,
  ranking,
} from '../../../test/fixtures/statements.js';
import { makeTextService } from '../../../test/fixtures/text-service.js';
import { SnapshotService } from '../../operations/snapshot.service.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import { workingChunkRows } from './ranking-bounds.rules.js';
import { SearchRepository } from './search.repository.js';
import { SearchService } from './search.service.js';
import type { SearchInput, WorkingBody } from './search.types.js';

/** A metadata search for `x`. */
function makeInput(changes: Partial<SearchInput> = {}): SearchInput {
  return {
    query: 'x',
    mode: 'metadata',
    limit: 5,
    authorize: () => Promise.resolve(),
    ...changes,
  };
}

function makeContentInput(changes: Partial<SearchInput> = {}): SearchInput {
  return makeInput({
    query: 'dragon',
    mode: 'content',
    limit: 10,
    ...changes,
  });
}

function setup(given: readonly ExpectedStatement[] = []) {
  const searchService = new SearchService(
    new EditionRepository(),
    new SearchRepository(),
    makeTextService(),
    new SnapshotService(),
  );
  const database = scriptedDatabase(given);
  const { db, queries } = database;
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  return {
    database,
    statements: database.statements,
    queries,
    pass: (ms: number) => {
      now += ms;
    },
    search: (changes?: Partial<SearchInput>) =>
      searchService.searchDocuments(db, scope, makeInput(changes)),
    searchContent: (changes?: Partial<SearchInput>) =>
      searchService.searchDocuments(db, scope, makeContentInput(changes)),
    searchAt: (changes?: Partial<SearchInput>) =>
      db.transaction((tx) =>
        searchService.searchDocumentsAt(tx, scope, makeInput(changes)),
      ),
    rank: (bodies: readonly WorkingBody[], query: string) =>
      db.transaction((tx) =>
        searchService.rankWorkingBodies(tx, bodies, query),
      ),
  };
}

test.each([
  {
    fault: 'a query without a positive term',
    input: makeContentInput({ query: 'or' }),
    expected: { kind: 'invalid_query', reason: 'no_positive_terms' },
  },
  {
    fault: 'an unreadable cursor',
    input: makeContentInput({ cursor: 'garbage!' }),
    expected: { kind: 'invalid_cursor' },
  },
  {
    fault: 'an excluded id that is no UUID',
    input: makeInput({ maskedDocumentIds: new Set(['one']) }),
    expected: { kind: 'invalid_query', reason: 'invalid_masked_id' },
  },
])(
  'DC-53 DC-115 DC-136 a search with $fault is refused before a transaction opens',
  async ({ input, expected }) => {
    const { search, statements } = setup();

    const result = await search(input);

    expect(result).toStrictEqual(expected);
    expect(statements).toStrictEqual([]);
  },
);

test('DC-47 DC-133 an authorization that throws reaches the caller, and nothing is read', async () => {
  const { search, queries } = setup();

  const searching = search({
    authorize: () => Promise.reject(new Error('denied')),
  });

  await expect(searching).rejects.toThrow('denied');
  expect(queries()).toStrictEqual([]);
});

test('DC-39 a search of a missing edition is not available', async () => {
  const { search } = setup([editionCheck(scope, false)]);

  const result = await search();

  expect(result).toStrictEqual({ kind: 'not_available' });
});

test('DC-51 DC-52 DC-77 a metadata search asks for no index, in one snapshot and under the usual budget', async () => {
  const { search, database, queries } = setup(metadataSearch());

  const result = await search();

  expect(result).toStrictEqual({ kind: 'ok', items: [] });
  expect(beginsOf(database)[0]?.text).toMatch(
    /isolation level repeatable read/i,
  );
  expect(queries()[1]?.values).toStrictEqual(['10000']);
});

test('DC-50 DC-114 DC-157 a page holds the limit, with the score, line and excerpt of each hit', async () => {
  const { searchContent } = setup(
    indexedSearch(
      [makeHit(), makeHit({ path: 'p2' }), makeHit({ path: 'p3' })],
      2,
    ),
  );

  const page = await searchContent({ limit: 2 });

  expect(page).toMatchObject({
    kind: 'ok',
    items: [
      { path: 'p1', score: 0.1, line: 5, excerpt: 'a dragon' },
      { path: 'p2', score: 0.1, line: 5, excerpt: 'a dragon' },
    ],
  });
  expect(page).toHaveProperty('nextCursor');
});

test('DC-50 a page holds at most 100 hits', async () => {
  const hits = Array.from({ length: 150 }, () => makeHit());
  const { searchContent } = setup(indexedSearch(hits, 100));

  const page = await searchContent({ limit: 1000 });

  expect.assert(page.kind === 'ok');
  expect(page.items).toHaveLength(100);
});

test('DC-76 DC-146 search text that does not match its body fails the search', async () => {
  const { searchContent } = setup(
    indexedSearch([makeHit(), makeHit({ verified: false })], 10),
  );

  const searching = searchContent();

  await expect(searching).rejects.toThrow(CorruptContentError);
});

test('DC-78 DC-89 a search that runs out of time says so, and its transaction commits', async () => {
  const { search, statements } = setup(
    metadataSearch(Object.assign(new Error('canceled'), { code: '57014' })),
  );

  const result = await search();

  expect(result).toStrictEqual({ kind: 'ok', items: [], incomplete: true });
  expect(statements.at(-1)?.text).toBe('commit');
});

test('DC-78 any other failure of a search reaches the caller', async () => {
  const { search } = setup(
    metadataSearch(Object.assign(new Error('broken'), { code: 'XX000' })),
  );

  const searching = search();

  await expect(searching).rejects.toThrow('Failed query');
});

test('DC-77 a search that cannot be serialized is tried again once', async () => {
  const conflict = Object.assign(new Error('conflict'), { code: '40001' });
  const { search, database } = setup([
    { statement: /^begin\b/i, times: 2, answer: conflict },
  ]);

  const searching = search();

  await expect(searching).rejects.toThrow('Failed query');
  expect(beginsOf(database)).toHaveLength(2);
});

test('DC-77 a search in the caller transaction refuses one that is no snapshot', async () => {
  const { searchAt } = setup([isolation('read committed')]);

  const searching = searchAt();

  await expect(searching).rejects.toThrow(
    'requires a REPEATABLE READ transaction, found read committed',
  );
});

test('DC-47 a search in the caller transaction opens no other', async () => {
  const { searchAt, database } = setup([
    isolation('repeatable read'),
    ...metadataSearch(),
  ]);

  const result = await searchAt();

  expect(result).toStrictEqual({ kind: 'ok', items: [] });
  expect(beginsOf(database)).toHaveLength(1);
});

test('DC-53 a search in the caller transaction refuses an empty query before it reads', async () => {
  const { searchAt, queries } = setup();

  const result = await searchAt({ query: '' });

  expect(result).toStrictEqual({ kind: 'invalid_query', reason: 'empty' });
  expect(queries()).toStrictEqual([]);
});

test('DC-50 DC-52 DC-89 DC-157 unindexed text is ranked by score then path, and says that the bound left some out', async () => {
  const { searchContent } = setup(
    unindexedSearch({ documents: DRAGONS, scores: DRAGON_SCORES }),
  );

  const page = await searchContent();

  expect(page).toMatchObject({
    kind: 'ok',
    items: [
      { path: 'c', line: 3, excerpt: 'dragon' },
      { path: 'a', line: 2, excerpt: 'the dragon sleeps' },
      { path: 'b', line: 1, excerpt: 'dragon first' },
    ],
    incomplete: true,
  });
});

test('DC-50 the next page of unindexed text goes on after the last hit', async () => {
  const { searchContent } = setup(
    unindexedSearch({ documents: DRAGONS, scores: DRAGON_SCORES }),
  );
  const first = await searchContent({ limit: 2 });
  expect.assert(first.kind === 'ok' && first.nextCursor !== undefined);

  const second = await searchContent({ limit: 2, cursor: first.nextCursor });

  expect.assert(second.kind === 'ok');
  expect(second.items.map(({ path }) => path)).toStrictEqual(['b']);
  expect(second.nextCursor).toBe(undefined);
});

test('DC-78 DC-89 ranking a whole edition is complete, and gets the time that decoding left', async () => {
  const { searchContent, pass, queries } = setup(
    unindexedSearch({
      documents: DRAGONS.slice(0, 3),
      scores: DRAGON_SCORES,
      whileDecoding: () => {
        pass(400);
      },
    }),
  );

  const result = await searchContent();

  const budgets = queries().filter(({ text }) =>
    text.includes('statement_timeout'),
  );
  expect(result).not.toHaveProperty('incomplete');
  expect(budgets.map(({ values }) => values)).toStrictEqual([
    ['10000'],
    ['9600'],
  ]);
});

test('DC-78 DC-89 a search whose time is up after decoding ranks nothing', async () => {
  const { searchContent, pass } = setup(
    unindexedSearch({
      documents: DRAGONS.slice(0, 3),
      whileDecoding: () => {
        pass(5);
      },
    }),
  );

  const result = await searchContent({ statementTimeoutMs: 5 });

  expect(result).toStrictEqual({ kind: 'ok', items: [], incomplete: true });
});

test('DC-89 a search whose time is up before decoding decodes nothing', async () => {
  const { searchContent, pass, queries } = setup(
    unindexedSearch({
      documents: DRAGONS.slice(0, 1),
      whileSelecting: () => {
        pass(5);
      },
    }).slice(0, 4),
  );

  const result = await searchContent({ statementTimeoutMs: 5 });

  expect(result).toStrictEqual({ kind: 'ok', items: [], incomplete: true });
  expect(queries()).toHaveLength(4);
});

test.each([
  {
    given: 'a query without a positive term',
    text: 'x',
    query: '-x',
    expected: { kind: 'invalid_query', reason: 'no_positive_terms' },
  },
  {
    given: 'a text with NUL',
    text: 'a\0',
    query: 'x',
    expected: { kind: 'invalid_bodies', reason: 'nul' },
  },
  {
    given: 'an empty text',
    text: '',
    query: 'x',
    expected: { kind: 'ok', ranked: [] },
  },
])(
  'DC-59 ranking working texts answers $given without a statement',
  async ({ text, query, expected }) => {
    const { rank, queries } = setup();

    const result = await rank([{ id: 'a', text }], query);

    expect(result).toStrictEqual(expected);
    expect(queries()).toStrictEqual([]);
  },
);

test('DC-59 working texts are ranked by score then id', async () => {
  const { rank } = setup([
    ranking('x', [
      { id: 'b', score: '0.2', best_chunk: 1 },
      { id: 'a', score: '0.2', best_chunk: 0 },
      { id: 'c', score: '0.9', best_chunk: 2 },
    ]),
  ]);

  const result = await rank([{ id: 'a', text: 'x' }], 'x');

  expect.assert(result.kind === 'ok');
  expect(result.ranked.map(({ id }) => id)).toStrictEqual(['c', 'a', 'b']);
});

test.each([
  { query: 'Dragon', line: 1001, excerpt: 'a dragon here\r' },
  { query: 'castle', line: null, excerpt: '🚀 é line\r' },
])(
  'DC-59 DC-114 the best line of a later piece of a long text is $line for $query',
  async ({ query, line, excerpt }) => {
    const text = `${'🚀 é line\r\n'.repeat(1000)}a dragon here\r\nend`;
    const working = workingChunkRows([{ id: 'w', text }]);
    expect.assert('rows' in working);
    const best = working.rows.findIndex(({ chunk }) =>
      chunk.includes('dragon'),
    );
    const { rank } = setup([
      ranking(query, [{ id: 'w', score: '0.5', best_chunk: best }]),
    ]);

    const result = await rank([{ id: 'w', text }], query);

    expect(best).toBeGreaterThan(0);
    expect(result).toStrictEqual({
      kind: 'ok',
      ranked: [{ id: 'w', score: 0.5, line, excerpt }],
    });
  },
);
