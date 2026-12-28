import { expect, test } from 'vitest';
import {
  rankingBatches,
  rankingPrefix,
  workingChunkRows,
} from './ranking-bounds.rules.js';

const MiB = 1024 * 1024;

function makeSizes(...sizes: number[]): { byteLength: number }[] {
  return sizes.map((byteLength) => ({ byteLength }));
}

function makeOnes(count: number): { byteLength: number }[] {
  return Array.from({ length: count }, () => ({ byteLength: 1 }));
}

function makeTexts(
  count: number,
  text: string,
): { id: string; text: string }[] {
  return Array.from({ length: count }, (_, i) => ({ id: String(i), text }));
}

test.each([
  { name: 'no body', bodies: [], ranked: 0, incomplete: false },
  {
    name: '64 MiB',
    bodies: makeSizes(32 * MiB, 32 * MiB),
    ranked: 2,
    incomplete: false,
  },
  { name: '500 bodies', bodies: makeOnes(500), ranked: 500, incomplete: false },
  { name: '501 bodies', bodies: makeOnes(501), ranked: 500, incomplete: true },
  {
    name: 'a second body that crosses 64 MiB',
    bodies: makeSizes(40 * MiB, 30 * MiB, 1),
    ranked: 1,
    incomplete: true,
  },
])(
  'DC-89 DC-150 of $name the first $ranked are ranked, and incomplete is $incomplete',
  ({ bodies, ranked, incomplete }) => {
    expect(rankingPrefix(bodies)).toStrictEqual({
      prefix: bodies.slice(0, ranked),
      incomplete,
    });
  },
);

test.each([
  { name: 'no body', bodies: [], batches: [] },
  { name: '101 bodies', bodies: makeOnes(101), batches: [50, 50, 1] },
  {
    name: 'bodies of 5, 3, a little, 8 and 9 MiB',
    bodies: makeSizes(5 * MiB, 3 * MiB, 1, 8 * MiB, 9 * MiB),
    batches: [2, 1, 1, 1],
  },
])(
  'DC-89 $name are decoded in order in batches of $batches',
  ({ bodies, batches }) => {
    const decoded = rankingBatches(bodies);

    expect(decoded.map((batch) => batch.length)).toStrictEqual(batches);
    expect(decoded.flat()).toStrictEqual(bodies);
  },
);

test.each([
  {
    name: 'two of one id',
    bodies: [
      { id: 'a', text: 'x' },
      { id: 'a', text: 'y' },
    ],
    reason: 'duplicate_id',
  },
  { name: 'one with NUL', bodies: makeTexts(1, 'a\0'), reason: 'nul' },
  {
    name: 'one with a lone surrogate',
    bodies: makeTexts(1, '\ud800'),
    reason: 'ill_formed',
  },
  {
    name: 'one over 8 MiB',
    bodies: makeTexts(1, 'x'.repeat(8 * MiB + 1)),
    reason: 'too_large',
  },
  {
    name: 'one over 8 MiB in bytes alone',
    bodies: makeTexts(1, '世'.repeat(2_796_203)),
    reason: 'too_large',
  },
  { name: '501', bodies: makeTexts(501, 'x'), reason: 'too_many' },
  {
    name: 'nine of 8 MiB',
    bodies: makeTexts(9, 'x'.repeat(8 * MiB)),
    reason: 'total_too_large',
  },
])(
  'DC-59 DC-89 working texts with $name are refused as $reason',
  ({ bodies, reason }) => {
    expect(workingChunkRows(bodies)).toMatchObject({ reason });
  },
);

test('DC-170 a stored body larger than a write now admits is still ranked', () => {
  const prepared = workingChunkRows(makeTexts(1, 'x'.repeat(MiB)));

  expect.assert('rows' in prepared);
  expect(prepared.rows).toHaveLength(256);
});

test('DC-59 DC-89 500 working texts are accepted', () => {
  const prepared = workingChunkRows(makeTexts(500, 'x'));

  expect.assert('rows' in prepared);
  expect(prepared.rows).toHaveLength(500);
});

test('DC-59 a working text gives one row for each of its chunks, and an empty one none', () => {
  const prepared = workingChunkRows([
    { id: 'long', text: 'x'.repeat(5000) },
    { id: 'empty', text: '' },
  ]);

  expect.assert('rows' in prepared);
  expect(prepared.rows).toStrictEqual([
    { id: 'long', ord: 0, chunk: 'x'.repeat(4096) },
    { id: 'long', ord: 1, chunk: 'x'.repeat(904) },
  ]);
  expect(prepared.chunks.get('empty')).toStrictEqual([]);
});
