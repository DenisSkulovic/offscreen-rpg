import assert from 'node:assert/strict';
import { test } from 'vitest';
import { RefusalError } from './refusal.errors.js';

test('API-42 a refusal carries its code and no other text', () => {
  const refusal = new RefusalError('writing_paused');
  assert.equal(refusal.name, 'RefusalError');
  assert.equal(refusal.message, 'writing_paused');
  assert.equal(refusal.code, 'writing_paused');
});
