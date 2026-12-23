import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isTitleWithinBounds } from './title.rules.js';

test('DC-2 DC-86 a title is 1 to 200 characters, counted in code points', () => {
  assert.equal(isTitleWithinBounds(''), false);
  assert.equal(isTitleWithinBounds('a'), true);
  assert.equal(isTitleWithinBounds('a'.repeat(200)), true);
  assert.equal(isTitleWithinBounds('a'.repeat(201)), false);
  assert.equal(isTitleWithinBounds('😀'.repeat(200)), true);
  assert.equal(isTitleWithinBounds('😀'.repeat(201)), false);
});
