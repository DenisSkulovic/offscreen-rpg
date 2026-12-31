import assert from 'node:assert/strict';
import { test } from 'vitest';
import { starterKeySchema } from './descriptor.schema.js';

const accepts = (value: string) => starterKeySchema.safeParse(value).success;

test('CPK-27 a key is 1 to 64 of a-z, 0-9 and the hyphen', () => {
  for (const value of ['a', 'a-9', 'k'.repeat(64)]) {
    assert.equal(accepts(value), true, value);
  }
  for (const value of ['', 'k'.repeat(65), 'A', 'a_b', 'a.b', 'a/b', 'a b']) {
    assert.equal(accepts(value), false, value);
  }
});
