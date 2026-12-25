import { expect, test } from 'vitest';
import { compareRanked, orderHits } from './ranked-hits.rules.js';
import type { RankedWorkingBody } from './search.types.js';

const rows = [
  makeRow('1', 'b'),
  makeRow('2', 'a'),
  makeRow('3', 'a'),
  makeRow('4', '\u{10000}'),
  makeRow('5', '\uffff'),
];
const ranked = [
  makeHit('1', 0.5),
  makeHit('2', 0.5),
  makeHit('3', 0.5),
  makeHit('4', 0.1),
  makeHit('5', 0.1),
  makeHit('without a version', 9),
];

function makeHit(id: string, score: number): RankedWorkingBody {
  return { id, score, line: null, excerpt: '' };
}

function makeRow(
  id: string,
  path: string,
): { document_id: string; path: string } {
  return { document_id: id, path };
}

test.each([
  { limit: 10, ids: ['2', '3', '1', '5', '4'] },
  { limit: 2, ids: ['2', '3'] },
])(
  'DC-50 the first $limit hits follow the score, then the bytes of the path, then the id',
  ({ limit, ids }) => {
    const placed = orderHits(ranked, rows, undefined, limit);

    expect(placed.map(({ hit }) => hit.id)).toStrictEqual(ids);
  },
);

test.each([
  {
    name: 'a hit with others of its path',
    after: { score: '0.5', path: 'a', documentId: '2' },
    ids: ['3', '1', '5', '4'],
  },
  {
    name: 'the last hit of its score',
    after: { score: '0.5', path: 'b', documentId: '1' },
    ids: ['5', '4'],
  },
  {
    name: 'the last hit',
    after: { score: '0.1', path: '\u{10000}', documentId: '4' },
    ids: [],
  },
  {
    name: 'a position without a score, which is none here,',
    after: { path: 'z', documentId: '1' },
    ids: ['2', '3', '1', '5', '4'],
  },
])('DC-50 the page after $name holds $ids', ({ after, ids }) => {
  const placed = orderHits(ranked, rows, after, 10);

  expect(placed.map(({ hit }) => hit.id)).toStrictEqual(ids);
});

test('DC-59 working texts are ordered by score, then id', () => {
  const hits = [makeHit('b', 0.2), makeHit('c', 0.9), makeHit('a', 0.2)];

  const ordered = hits.sort(compareRanked);

  expect(ordered.map(({ id }) => id)).toStrictEqual(['c', 'a', 'b']);
});

test('DC-59 a working text is level with itself', () => {
  expect(compareRanked(makeHit('a', 1), makeHit('a', 1))).toBe(0);
});
