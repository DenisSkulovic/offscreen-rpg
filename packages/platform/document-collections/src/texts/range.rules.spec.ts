import { expect, test } from 'vitest';
import { sliceUtf16, windowUtf16 } from './range.rules.js';

const LIMIT = 32_768;
const text = 'a😀b';

test('DC-41 a read that names no end goes to the end of the text', () => {
  expect(sliceUtf16(text, 0)).toStrictEqual({ kind: 'ok', text });
});

test.each([
  { start: 0, end: 4, part: 'a😀b' },
  { start: 1, end: 3, part: '😀' },
  { start: 3, end: 4, part: 'b' },
  { start: 4, end: 4, part: '' },
])(
  'DC-41 the range from $start to $end is exactly "$part"',
  ({ start, end, part }) => {
    expect(sliceUtf16(text, start, end)).toStrictEqual({
      kind: 'ok',
      text: part,
    });
  },
);

test.each([
  { name: 'starts inside a pair', start: 2, end: 4 },
  { name: 'ends inside a pair', start: 0, end: 2 },
  { name: 'is reversed', start: 3, end: 2 },
  { name: 'ends after the text', start: 0, end: 5 },
  { name: 'starts before the text', start: -1, end: 2 },
  { name: 'starts at a fraction', start: 0.5, end: 2 },
  { name: 'ends at a fraction', start: 0, end: 3.5 },
])('DC-41 a range that $name is invalid', ({ start, end }) => {
  expect(sliceUtf16(text, start, end)).toStrictEqual({ kind: 'invalid_range' });
});

test.each([
  { name: 'not named', end: undefined },
  { name: 'of exactly the limit', end: LIMIT },
])(
  'DC-87 a window whose end is $name holds 32,768 units and says where to continue',
  ({ end }) => {
    const window = windowUtf16('a'.repeat(LIMIT + 1), 0, end);

    expect(window).toStrictEqual({
      kind: 'ok',
      text: 'a'.repeat(LIMIT),
      start: 0,
      end: LIMIT,
      nextStart: LIMIT,
    });
  },
);

test('DC-87 DC-92 a window ends before a pair that its limit would split', () => {
  const window = windowUtf16(`${'a'.repeat(LIMIT - 1)}\u{1F600}tail`);

  expect(window).toStrictEqual({
    kind: 'ok',
    text: 'a'.repeat(LIMIT - 1),
    start: 0,
    end: LIMIT - 1,
    nextStart: LIMIT - 1,
  });
});

test('DC-92 the last window of a text says nothing of a next one', () => {
  expect(windowUtf16('abc', 1)).toStrictEqual({
    kind: 'ok',
    text: 'bc',
    start: 1,
    end: 3,
  });
});

test.each([
  {
    name: 'over 32,768 units',
    length: LIMIT + 1,
    start: 0,
    end: LIMIT + 1,
  },
  { name: 'that ends after the text', length: 3, start: 0, end: 4 },
  { name: 'that starts after the text', length: 3, start: 4, end: undefined },
])(
  'DC-87 DC-92 a window $name is invalid and is not cut',
  ({ length, start, end }) => {
    expect(windowUtf16('a'.repeat(length), start, end)).toStrictEqual({
      kind: 'invalid_range',
    });
  },
);
