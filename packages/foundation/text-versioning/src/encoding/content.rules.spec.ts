import { createHash } from 'node:crypto';

import { expect, test } from 'vitest';

import {
  calculateBytesDigest,
  calculateDigest,
  measureText,
} from './content.rules.js';

const LIMIT = 8_388_608;
// Two bytes each: the limit counts bytes, not characters.
const FULL = 'é'.repeat(LIMIT / 2);

test('TV-4 the digest is the lowercase hex SHA-256 of the UTF-8 bytes', () => {
  const text = 'tail ✓ é';
  const expected = createHash('sha256')
    .update(Buffer.from(text, 'utf8'))
    .digest('hex');

  const digest = calculateDigest(text);

  expect(digest).toBe(expected);
  expect(calculateBytesDigest(Buffer.from(text, 'utf8'))).toBe(expected);
  expect(digest).toMatch(/^[0-9a-f]{64}$/);
});

test.each([
  { call: 'calculateDigest', refused: () => calculateDigest('a\ud800b') },
  { call: 'measureText', refused: () => measureText('a\udc00') },
])(
  'TV-5 $call refuses a text that is not well-formed Unicode',
  ({ refused }) => {
    expect(refused).toThrow(RangeError);
  },
);

test('TV-20 a text of 8 MiB of UTF-8 is accepted', () => {
  const length = measureText(FULL);

  expect(length).toBe(LIMIT);
  expect(calculateDigest(FULL)).toMatch(/^[0-9a-f]{64}$/);
});

test.each([
  { call: 'measureText', refused: () => measureText(`${FULL}a`) },
  {
    call: 'calculateDigest',
    refused: () => calculateDigest('x'.repeat(LIMIT + 1)),
  },
])('TV-20 $call refuses a text one byte over 8 MiB', ({ refused }) => {
  expect(refused).toThrow(RangeError);
});
