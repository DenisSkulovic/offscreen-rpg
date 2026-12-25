import assert from 'node:assert/strict';
import { test } from 'vitest';
import { conflict, refused } from './refusal.rules.js';

test('a refusal names its code and a conflict is told apart from it', () => {
  assert.deepEqual(refused('frozen'), { kind: 'refused', code: 'frozen' });
  assert.deepEqual(conflict, { kind: 'conflict' });
});
