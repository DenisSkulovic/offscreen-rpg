import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'vitest';
import {
  calculateBytesDigest,
  calculateDigest,
  measureText,
} from './content.rules.js';

const limit = 8_388_608;

test('TV-4 the digest is the lowercase hex SHA-256 of the UTF-8 bytes', () => {
  const text = 'tail ✓ é';
  const expected = createHash('sha256')
    .update(Buffer.from(text, 'utf8'))
    .digest('hex');
  assert.equal(calculateDigest(text), expected);
  assert.equal(calculateBytesDigest(Buffer.from(text, 'utf8')), expected);
  assert.match(calculateDigest(text), /^[0-9a-f]{64}$/);
});

test('TV-5 a text that is not well-formed Unicode is refused', () => {
  assert.throws(() => calculateDigest('a\ud800b'), RangeError);
  assert.throws(() => measureText('a\udc00'), RangeError);
});

test('TV-20 a text of 8 MiB of UTF-8 is accepted and one byte more is refused', () => {
  // Two bytes each: the limit counts bytes, not characters.
  const full = 'é'.repeat(limit / 2);
  assert.equal(measureText(full), limit);
  assert.match(calculateDigest(full), /^[0-9a-f]{64}$/);
  assert.throws(() => measureText(`${full}a`), RangeError);
  assert.throws(() => calculateDigest('x'.repeat(limit + 1)), RangeError);
});
