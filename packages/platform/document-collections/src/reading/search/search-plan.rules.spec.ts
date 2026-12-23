import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cursorBinding, decodeCursor, encodeCursor } from './cursor.rules.js';
import { planSearch, searchPage } from './search-plan.rules.js';
import type { SearchRequest } from './search.types.js';

const ref = {
  collectionId: '00000000-0000-4000-8000-000000000001',
  edition: 3,
};
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const base: SearchRequest = { query: 'x', mode: 'content', limit: 10 };
const planned = (over: Partial<SearchRequest> = {}) => {
  const result = planSearch(ref, { ...base, ...over });
  assert.ok('plan' in result);
  return result.plan;
};

test('DC-87 a search page holds 1 to 100 hits', () => {
  for (const [limit, held] of [
    [0, 1],
    [-5, 1],
    [2.9, 2],
    [100, 100],
    [101, 100],
  ] as const) {
    assert.equal(planned({ limit }).limit, held, String(limit));
  }
});

test('DC-89 the statement budget is 10 seconds unless the caller names one, never under 1 ms', () => {
  assert.equal(planned().timeoutMs, 10_000);
  assert.equal(planned({ statementTimeoutMs: 2500.9 }).timeoutMs, 2500);
  assert.equal(planned({ statementTimeoutMs: 0 }).timeoutMs, 1);
});

test('DC-53 DC-58 a bad query, mask or cursor is refused, in that order', () => {
  const refused = (over: Partial<SearchRequest>) => {
    const result = planSearch(ref, { ...base, ...over });
    assert.ok('refused' in result);
    return result.refused;
  };
  const bad = new Set(['nope']);
  assert.deepEqual(
    refused({ query: '', maskedDocumentIds: bad, cursor: '!' }),
    { kind: 'invalid-query', reason: 'empty' },
  );
  assert.deepEqual(refused({ maskedDocumentIds: bad, cursor: '!' }), {
    kind: 'invalid-query',
    reason: 'invalid-masked-id',
  });
  assert.deepEqual(refused({ cursor: '!' }), { kind: 'invalid-cursor' });
  assert.deepEqual(refused({ cursor: '' }), { kind: 'invalid-cursor' });
});

test('DC-50 a plan resumes after a cursor of its own edition, mode and query', () => {
  const key = { score: '0.5', path: 'a', documentId: ID };
  const cursor = encodeCursor(cursorBinding(ref, 'content', 'x'), key);
  assert.deepEqual(planned({ cursor }).after, key);
});

const item = (path: string) => ({
  documentId: ID,
  versionId: ID,
  path,
  line: null,
});
const found = (count: number, incomplete: boolean) => {
  const paths = Array.from({ length: count }, (_, i) => `p${String(i + 1)}`);
  return {
    items: paths.map(item),
    keys: paths.map((path) => ({ score: '1', path, documentId: ID })),
    incomplete,
  };
};

test('DC-50 DC-78 a page continues after its last hit only when more were found, and says incomplete only then', () => {
  const plan = planned({ limit: 2 });
  const full = searchPage(found(3, true), plan);
  assert.ok(full.kind === 'ok');
  assert.deepEqual(
    full.items.map((i) => i.path),
    ['p1', 'p2'],
  );
  assert.equal(
    decodeCursor(full.nextCursor ?? '', plan.binding, 'content')?.path,
    'p2',
  );
  assert.equal(full.incomplete, true);
  assert.deepEqual(searchPage(found(2, false), plan), {
    kind: 'ok',
    items: [item('p1'), item('p2')],
  });
});
