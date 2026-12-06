import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SearchResult } from '@offscreen/document-collections';
import {
  mergeOverlaySearch,
  overlaySearch,
  type WorkingRank,
} from '../../src/writer/search-overlay.js';

const item = (path: string, score: number, id = path) => ({
  documentId: id,
  versionId: 'v',
  path,
  line: 1,
  score,
});
const ok = (
  items: ReturnType<typeof item>[],
  extra: { nextCursor?: string; incomplete?: true } = {},
): Extract<SearchResult, { kind: 'ok' }> => ({ kind: 'ok', items, ...extra });
const rank = (
  items: ReturnType<typeof item>[],
  incomplete = false,
): WorkingRank => ({
  items,
  incomplete,
});
const paths = (r: SearchResult): string[] =>
  r.kind === 'ok' ? r.items.map((i) => i.path) : [];

test('merge orders by score then path before the limit and strips scores', () => {
  const r = mergeOverlaySearch(
    ok([item('b.md', 0.5), item('d.md', 0.1)]),
    rank([item('a.md', 0.5), item('c.md', 0.9)]),
    3,
  );
  assert.deepEqual(paths(r), ['c.md', 'a.md', 'b.md']);
  assert.ok(r.kind === 'ok' && r.items.every((i) => !('score' in i)));
  assert.equal(
    r.kind === 'ok' && r.incomplete,
    true,
    'a base item cut by the merge is reported',
  );
});

test('merge keeps the base cursor and reports a cut working item as incomplete', () => {
  const r = mergeOverlaySearch(
    ok([item('a.md', 0.9)], { nextCursor: 'c1' }),
    rank([item('w.md', 0.1)]),
    1,
  );
  assert.deepEqual(paths(r), ['a.md']);
  assert.equal(r.kind === 'ok' && r.nextCursor, 'c1');
  assert.equal(
    r.kind === 'ok' && r.incomplete,
    true,
    'a cut working item is not on any cursor page, so it is incomplete',
  );
});

test('merge is complete when nothing is cut', () => {
  const r = mergeOverlaySearch(
    ok([item('a.md', 0.9)]),
    rank([item('w.md', 0.1)]),
    2,
  );
  assert.deepEqual(paths(r), ['a.md', 'w.md']);
  assert.equal(r.kind === 'ok' && r.incomplete, undefined);
});

test('working incompleteness and base incompleteness both surface', () => {
  assert.equal(
    (mergeOverlaySearch(ok([]), rank([], true), 5) as { incomplete?: true })
      .incomplete,
    true,
  );
  assert.equal(
    (
      mergeOverlaySearch(ok([], { incomplete: true }), rank([]), 5) as {
        incomplete?: true;
      }
    ).incomplete,
    true,
  );
});

const query = { query: 'x', mode: 'content' as const, limit: 5 };

test('overlaySearch merges on the first content page only', async () => {
  const calls: string[] = [];
  const parts = (q: Parameters<typeof overlaySearch>[0]['query']) => ({
    query: q,
    signal: new AbortController().signal,
    base: async () => ok([item('b.md', 0.2)]),
    working: async () => {
      calls.push('working');
      return rank([item('w.md', 0.8)]);
    },
  });
  assert.deepEqual(paths(await overlaySearch(parts(query))), ['w.md', 'b.md']);
  assert.deepEqual(
    paths(await overlaySearch(parts({ ...query, cursor: 'c' }))),
    ['b.md'],
  );
  assert.deepEqual(
    paths(await overlaySearch(parts({ ...query, mode: 'metadata' }))),
    ['b.md'],
  );
  assert.equal(calls.length, 1);
});

test('overlaySearch passes a refusal through and reports an aborted call as incomplete', async () => {
  const refusal: SearchResult = { kind: 'invalid-query', reason: 'empty' };
  assert.deepEqual(
    await overlaySearch({
      query,
      signal: new AbortController().signal,
      base: async () => refusal,
      working: async () => rank([]),
    }),
    refusal,
  );
  const controller = new AbortController();
  controller.abort();
  const r = await overlaySearch({
    query,
    signal: controller.signal,
    base: async () => ok([item('b.md', 1)]),
    working: async () => rank([]),
  });
  assert.deepEqual(r, { kind: 'ok', items: [], incomplete: true });
});
