import assert from 'node:assert/strict';
import { test } from 'node:test';
import { likeContains } from './like-pattern.rules.js';

test('DC-51 LIKE metacharacters are escaped', () => {
  assert.equal(likeContains('100%_a\\b'), '%100\\%\\_a\\\\b%');
  assert.equal(likeContains('plain'), '%plain%');
});
