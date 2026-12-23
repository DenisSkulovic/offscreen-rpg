import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RefusalError } from './refusal.errors.js';

test('API-42 a refusal carries its code, the maximum where one is added, and no other text', () => {
  const refusal = new RefusalError('maximum_changed', { maximum: '12' });
  assert.equal(refusal.name, 'RefusalError');
  assert.equal(refusal.message, 'maximum_changed');
  assert.equal(refusal.code, 'maximum_changed');
  assert.deepEqual(refusal.extra, { maximum: '12' });
});
