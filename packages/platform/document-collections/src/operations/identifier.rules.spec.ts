import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isUuid } from './identifier.rules.js';

test('an id is a UUID in any letter case, and nothing around it', () => {
  const id = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
  assert.equal(isUuid(id), true);
  assert.equal(isUuid(id.toUpperCase()), true);
  assert.equal(isUuid(` ${id}`), false);
  assert.equal(isUuid(`${id}0`), false);
  assert.equal(isUuid(id.replaceAll('-', '')), false);
});
