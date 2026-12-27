import { expect, test } from 'vitest';
import { cursorBinding, encodeCursor } from './cursor.rules.js';
import { planSearch, searchPage } from './search-plan.rules.js';
import type { SearchPlan } from './search-plan.rules.js';
import type { FoundHits, SearchItem, SearchRequest } from './search.types.js';

const ref = {
  collectionId: '00000000-0000-4000-8000-000000000001',
  edition: 3,
};
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';

function makeRequest(changes: Partial<SearchRequest> = {}): SearchRequest {
  return { query: 'x', mode: 'content', limit: 10, ...changes };
}

function makePlan(changes: Partial<SearchRequest> = {}): SearchPlan {
  const planned = planSearch(ref, makeRequest(changes));
  expect.assert('plan' in planned);
  return planned.plan;
}

function makeItem(path: string): SearchItem {
  return { documentId: ID, versionId: ID, path, line: null };
}

function makeFound(paths: readonly string[], incomplete = false): FoundHits {
  return {
    items: paths.map((path) => makeItem(path)),
    keys: paths.map((path) => ({ score: '1', path, documentId: ID })),
    incomplete,
  };
}

test.each([
  { asked: 0, held: 1 },
  { asked: -5, held: 1 },
  { asked: 2.9, held: 2 },
  { asked: 100, held: 100 },
  { asked: 101, held: 100 },
])(
  'DC-151 DC-155 a search page of $asked hits holds $held',
  ({ asked, held }) => {
    expect(makePlan({ limit: asked }).limit).toBe(held);
  },
);

test.each([
  { asked: undefined, held: 10_000 },
  { asked: 2500.9, held: 2500 },
  { asked: 0, held: 1 },
])(
  'DC-89 a statement of a search asked for $asked ms runs at most $held ms',
  ({ asked, held }) => {
    expect(makePlan({ statementTimeoutMs: asked }).timeoutMs).toBe(held);
  },
);

test.each([
  {
    name: 'a bad query before all else',
    changes: { query: '', cursor: '!' },
    refused: { kind: 'invalid_query', reason: 'empty' },
  },
  {
    name: 'an unreadable continuation',
    changes: { cursor: '!' },
    refused: { kind: 'invalid_cursor' },
  },
  {
    name: 'an empty continuation',
    changes: { cursor: '' },
    refused: { kind: 'invalid_cursor' },
  },
])('DC-53 DC-115 a search refuses $name', ({ changes, refused }) => {
  expect(planSearch(ref, makeRequest(changes))).toStrictEqual({ refused });
});

test('DC-50 a search plan leaves no document out because a caller names it', () => {
  const named = { maskedDocumentIds: new Set(['nope']) };

  const planned = planSearch(ref, { ...makeRequest(), ...named });

  expect(planned).toStrictEqual({
    plan: {
      limit: 10,
      binding: cursorBinding(ref, 'content', 'x'),
      after: undefined,
      timeoutMs: 10_000,
    },
  });
});

test('DC-50 a search resumes after a continuation of its own edition, mode and query', () => {
  const key = { score: '0.5', path: 'a', documentId: ID };
  const cursor = encodeCursor(cursorBinding(ref, 'content', 'x'), key);

  const plan = makePlan({ cursor });

  expect(plan.after).toStrictEqual(key);
});

test('DC-50 DC-78 a page with a hit beyond its limit continues after its last hit and says when it is incomplete', () => {
  const plan = makePlan({ limit: 2 });

  const page = searchPage(makeFound(['p1', 'p2', 'p3'], true), plan);

  expect(page).toStrictEqual({
    kind: 'ok',
    items: [makeItem('p1'), makeItem('p2')],
    nextCursor: encodeCursor(plan.binding, {
      score: '1',
      path: 'p2',
      documentId: ID,
    }),
    incomplete: true,
  });
});

test('DC-50 the last page of a whole search has no continuation', () => {
  const plan = makePlan({ limit: 2 });

  const page = searchPage(makeFound(['p1', 'p2']), plan);

  expect(page).toStrictEqual({
    kind: 'ok',
    items: [makeItem('p1'), makeItem('p2')],
  });
});
