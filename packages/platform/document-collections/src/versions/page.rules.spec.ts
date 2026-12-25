import { expect, test } from 'vitest';
import { clampLimit, MAX_PAGE, splitPage } from './page.rules.js';

test.each([
  { asked: undefined, held: 100 },
  { asked: -1, held: 1 },
  { asked: 0, held: 1 },
  { asked: Number.NaN, held: 1 },
  { asked: 1, held: 1 },
  { asked: 2.9, held: 2 },
  { asked: 100, held: 100 },
  { asked: 101, held: 100 },
])(
  'DC-151 DC-155 a page limit of $asked is held to $held',
  ({ asked, held }) => {
    expect(clampLimit(asked)).toBe(held);
  },
);

test('DC-155 a page whose limit is not named holds what is usual for it', () => {
  expect(clampLimit(undefined, 50)).toBe(50);
});

test('DC-151 a page holds at most 100 items', () => {
  expect(MAX_PAGE).toBe(100);
});

test('DC-40 a page with a row beyond its limit continues after its last row', () => {
  expect(splitPage([1, 2, 3], 2)).toStrictEqual({
    page: [1, 2],
    continueAfter: 2,
  });
});

test.each([{ rows: [1, 2] }, { rows: [] }])(
  'DC-40 the last page, of $rows.length rows, has no continuation',
  ({ rows }) => {
    expect(splitPage(rows, 2)).toStrictEqual({ page: rows });
  },
);
