import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  contentHashSchema,
  releaseVersionSchema,
  starterKeySchema,
} from './descriptor.schema.js';

const accepts = (
  schema: { safeParse(value: unknown): { success: boolean } },
  value: unknown,
) => schema.safeParse(value).success;

test('CPK-13 a digest is exactly 64 lowercase hexadecimal characters', () => {
  assert.equal(accepts(contentHashSchema, '0123456789abcdef'.repeat(4)), true);
  for (const value of [
    'a'.repeat(63),
    'a'.repeat(65),
    'A'.repeat(64),
    'g'.repeat(64),
    `${'a'.repeat(64)}\n`,
  ]) {
    assert.equal(accepts(contentHashSchema, value), false, value);
  }
});

test('CPK-27 a key is 1 to 64 of a-z, 0-9 and the hyphen', () => {
  for (const value of ['a', 'a-9', 'k'.repeat(64)]) {
    assert.equal(accepts(starterKeySchema, value), true, value);
  }
  for (const value of ['', 'k'.repeat(65), 'A', 'a_b', 'a.b', 'a/b', 'a b']) {
    assert.equal(accepts(starterKeySchema, value), false, value);
  }
});

test('CPK-27 a release version is a whole number from 1 to 2147483647', () => {
  for (const value of [1, 2_147_483_647]) {
    assert.equal(accepts(releaseVersionSchema, value), true, String(value));
  }
  for (const value of [0, -1, 1.5, 2_147_483_648, '1']) {
    assert.equal(accepts(releaseVersionSchema, value), false, String(value));
  }
});
