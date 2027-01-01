import assert from 'node:assert/strict';
import { test } from 'vitest';
import { wellFormed } from './well-formed.rules.js';

test('STY-54 a lone surrogate and NUL are never well formed', () => {
  assert.equal(wellFormed('a \u{1F600}'), true);
  assert.equal(wellFormed('a\uD800'), false);
  assert.equal(wellFormed('a\uDC00b'), false);
  assert.equal(wellFormed('a\0'), false);
});
