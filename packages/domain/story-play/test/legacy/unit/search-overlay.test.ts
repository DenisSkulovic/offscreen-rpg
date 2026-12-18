import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { LocalToolRefusal } from '@offscreen/agents/composition';
import type { SearchResult } from '@offscreen/document-collections';
import {
  matchLiveMetadata,
  mergeOverlaySearch,
  overlaySearch,
  type WorkingRank,
} from '../../../src/legacy/writing/retrieval/search.js';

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
  r.kind === 'ok' ? r.items.map((i: { path: string }) => i.path) : [];

test('merge orders by score then path before the limit and strips scores', () => {
  const r = mergeOverlaySearch(
    ok([item('b.md', 0.5), item('d.md', 0.1)]),
    rank([item('a.md', 0.5), item('c.md', 0.9)]),
    3,
  );
  assert.deepEqual(paths(r), ['c.md', 'a.md', 'b.md']);
  assert.ok(
    r.kind === 'ok' && r.items.every((i: { path: string }) => !('score' in i)),
  );
  assert.equal(r.incomplete, true, 'a base item cut by the merge is reported');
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
  const workingCut = mergeOverlaySearch(ok([]), rank([], true), 5);
  assert.equal(workingCut.kind === 'ok' && workingCut.incomplete, true);
  const baseCut = mergeOverlaySearch(ok([], { incomplete: true }), rank([]), 5);
  assert.equal(baseCut.kind === 'ok' && baseCut.incomplete, true);
});

const query = { query: 'x', mode: 'content' as const, limit: 5 };

test('overlaySearch merges on the first page of either mode only', async () => {
  const calls: string[] = [];
  const parts = (q: Parameters<typeof overlaySearch>[0]['query']) => ({
    query: q,
    signal: new AbortController().signal,
    base: () => Promise.resolve(ok([item('b.md', 0.2)])),
    working: () => {
      calls.push('working');
      return Promise.resolve(rank([item('w.md', 0.8)]));
    },
  });
  assert.deepEqual(paths(await overlaySearch(parts(query))), ['w.md', 'b.md']);
  assert.deepEqual(
    paths(await overlaySearch(parts({ ...query, cursor: 'c' }))),
    ['b.md'],
  );
  assert.deepEqual(
    paths(await overlaySearch(parts({ ...query, mode: 'metadata' }))),
    ['w.md', 'b.md'],
  );
  assert.equal(calls.length, 2);
});

test('overlaySearch passes a refusal through and reports an aborted call as incomplete', async () => {
  const refusal: SearchResult = { kind: 'invalid-query', reason: 'empty' };
  assert.deepEqual(
    await overlaySearch({
      query,
      signal: new AbortController().signal,
      base: () => Promise.resolve(refusal),
      working: () => Promise.resolve(rank([])),
    }),
    refusal,
  );
  const controller = new AbortController();
  controller.abort();
  const r = await overlaySearch({
    query,
    signal: controller.signal,
    base: () => Promise.resolve(ok([item('b.md', 1)])),
    working: () => Promise.resolve(rank([])),
  });
  assert.deepEqual(r, { kind: 'ok', items: [], incomplete: true });
});

/** Rows as the scripted driver takes them: keyed by position, which is the select order. */
const positional = (rows: unknown[][]) =>
  rows.map((row) => Object.fromEntries(row.entries()));

test('working metadata matches path, pinned title and labels literally, with the exact revision', async () => {
  // Scripted statements in order: the set's base, its live candidate files, the pinned metadata.
  const file = (id: string, path: string, base: string | null = null) => [
    id,
    path,
    '7',
    base,
  ];
  const selects: { sql: string; params: unknown[] }[] = [];
  const { db } = scriptedDatabase(({ text, values: params }) => {
    let rows: unknown[][] = [];
    if (text.includes('"working_set"')) {
      rows = [['c', 3]];
    } else if (text.includes('"working_file"')) {
      rows = [
        file('1', 'a_100%.md'),
        file('2', 'moved.md', 'v2'),
        file('3', 'other.md', 'v3'),
        file('4', 'aX100Y.md'),
        file('5', 'Harbor.md', 'v5'),
      ];
    } else if (text.includes('"collection_document_version"')) {
      rows = [
        ['2', 'v2', 'Pinned harbor', []],
        ['3', 'v3', 'Other', ['harbor']],
        ['5', 'v5', 'Pinned', []],
      ];
    }
    selects.push({ sql: text, params: [...params] });
    return positional(rows);
  });
  const match = async (text: string) =>
    (
      await db.transaction((tx) =>
        matchLiveMetadata({
          tx,
          setId: 'w',
          query: text,
          deadlineAt: performance.now() + 60_000,
        }),
      )
    ).items;
  assert.deepEqual(
    (await match('harbor')).map((i) => i.documentId),
    ['2', '3'],
  );
  assert.deepEqual(
    (await match('_100%')).map((i) => i.documentId),
    ['1'],
  );
  assert.deepEqual(
    (await match('Harbor')).map((i) => i.documentId),
    ['5'],
  );
  const [found] = await match('aX100Y');
  assert.ok(found);
  assert.deepEqual(
    [found.versionId, found.line, found.source],
    ['working:7', null, { revision: 7 }],
  );
  // The pinned lookup is bound to the set's own collection and base edition.
  const pinned = selects.find((x) =>
    x.sql.includes('"collection_document_version"'),
  );
  assert.ok(pinned);
  assert.match(pinned.sql, /collection_document_version/);
  assert.ok(pinned.params.includes('c') && pinned.params.includes('v2'));
});

test("working metadata refuses a recorded base that is not the document's own pinned version", async () => {
  // Missing; another document's; and a version another live file validly owns.
  const cases = [
    { files: [['2', 'moved.md', '7', 'v2']], pinned: [] },
    {
      files: [['2', 'moved.md', '7', 'v2']],
      pinned: [['9', 'v2', 'Other document', []]],
    },
    {
      files: [
        ['9', 'owner.md', '7', 'v2'],
        ['2', 'moved.md', '7', 'v2'],
      ],
      pinned: [['9', 'v2', 'Other document', []]],
    },
  ];
  for (const { files, pinned } of cases) {
    const { db } = scriptedDatabase(({ text }) => {
      let rows: unknown[][] = [];
      if (text.includes('"working_set"')) {
        rows = [['c', 3]];
      } else if (text.includes('"working_file"')) {
        rows = files;
      } else if (text.includes('"collection_document_version"')) {
        rows = pinned;
      }
      return positional(rows);
    });
    await assert.rejects(
      db.transaction((tx) =>
        matchLiveMetadata({
          tx,
          setId: 'w',
          query: 'moved',
          deadlineAt: performance.now() + 60_000,
        }),
      ),
      (e: unknown) =>
        e instanceof LocalToolRefusal &&
        e.refusal === 'failed' &&
        e.code === 'corrupt',
    );
  }
});
