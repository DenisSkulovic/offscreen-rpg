import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conflict, denied } from './refusal.rules.js';

test('a refusal names its reason and a conflict is told apart from it', () => {
  assert.deepEqual(denied('frozen'), { status: 'denied', reason: 'frozen' });
  assert.deepEqual(conflict, { status: 'conflict' });
});
