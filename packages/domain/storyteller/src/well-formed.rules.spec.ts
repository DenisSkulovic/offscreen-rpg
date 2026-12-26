import assert from 'node:assert/strict';
import { test } from 'vitest';
import { wellFormed } from './well-formed.rules.js';

test('STL-84 STL-85 stored text has no lone surrogate and no NUL; a surrogate pair is kept', () => {
  assert.ok(wellFormed('a😀é'));
  assert.ok(!wellFormed('x\ud800'));
  assert.ok(!wellFormed('\udc00x'));
  assert.ok(!wellFormed('a\0b'));
});
