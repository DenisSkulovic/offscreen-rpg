import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wellFormed, wellFormedScalar } from './well-formed.rules.js';

test('STY-46: a lone surrogate is never well formed, and NUL only as a scalar', () => {
  assert.equal(wellFormed('a \u{1F600}'), true);
  assert.equal(wellFormed('a\uD800'), false);
  assert.equal(wellFormedScalar('a\uD800'), false);
  assert.equal(wellFormedScalar('a\uDC00b'), false);
  assert.equal(wellFormed('a\0'), false);
  assert.equal(wellFormedScalar('a\0'), true);
});
