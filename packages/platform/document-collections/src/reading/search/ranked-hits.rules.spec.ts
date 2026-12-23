import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareRanked, orderHits } from './ranked-hits.rules.js';

const hit = (id: string, score: number) => ({ id, score, line: null });
const row = (id: string, path: string) => ({ document_id: id, path });
const rows = [
  row('1', 'b'),
  row('2', 'a'),
  row('3', 'a'),
  row('4', '\u{10000}'),
  row('5', '\uffff'),
];
const ranked = [
  hit('1', 0.5),
  hit('2', 0.5),
  hit('3', 0.5),
  hit('4', 0.1),
  hit('5', 0.1),
  hit('9', 9),
];
const ids = (placed: { hit: { id: string } }[]) => placed.map((p) => p.hit.id);

test('DC-50 hits are ordered by score, then UTF-8 path bytes, then document id; one with no version is dropped', () => {
  assert.deepEqual(ids(orderHits(ranked, rows, undefined, 10)), [
    '2',
    '3',
    '1',
    '5',
    '4',
  ]);
  assert.deepEqual(ids(orderHits(ranked, rows, undefined, 2)), ['2', '3']);
});

test('DC-50 hits after a cursor exclude it and everything before it', () => {
  const after = (score: string, path: string, documentId: string) =>
    ids(orderHits(ranked, rows, { score, path, documentId }, 10));
  assert.deepEqual(after('0.5', 'a', '2'), ['3', '1', '5', '4']);
  assert.deepEqual(after('0.5', 'b', '1'), ['5', '4']);
  assert.deepEqual(after('0.1', '\u{10000}', '4'), []);
  // A cursor with no score is no position in ranked order.
  assert.equal(
    orderHits(ranked, rows, { path: 'z', documentId: '1' }, 10).length,
    5,
  );
});

test('DC-59 ranked working texts are ordered by score, then id', () => {
  const sorted = [hit('b', 0.2), hit('c', 0.9), hit('a', 0.2)].sort(
    compareRanked,
  );
  assert.deepEqual(
    sorted.map((h) => h.id),
    ['c', 'a', 'b'],
  );
  assert.equal(compareRanked(hit('a', 1), hit('a', 1)), 0);
});
