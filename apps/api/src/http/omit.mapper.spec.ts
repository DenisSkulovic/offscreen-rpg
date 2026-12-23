import assert from 'node:assert/strict';
import { test } from 'node:test';
import { omit } from './omit.mapper.js';

test('API-34 the copy lacks the one member and the original keeps it', () => {
  const result = { status: 'ok', title: 'A story', passages: 2 };
  assert.deepEqual(omit(result, 'status'), { title: 'A story', passages: 2 });
  assert.equal(result.status, 'ok');
});
