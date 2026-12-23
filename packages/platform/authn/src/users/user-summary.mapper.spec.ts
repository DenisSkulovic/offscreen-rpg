import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toUserSummary } from './user-summary.mapper.js';

test('AN-32 a row becomes the id, the name and the sign-up time in ISO 8601, and nothing else', () => {
  const row = {
    id: 'u1',
    name: 'Ada',
    createdAt: new Date(Date.UTC(2026, 0, 2, 3, 4, 5, 6)),
    email: 'ada@example.com',
  };
  assert.deepEqual(toUserSummary(row), {
    userId: 'u1',
    name: 'Ada',
    createdAt: '2026-01-02T03:04:05.006Z',
  });
});
