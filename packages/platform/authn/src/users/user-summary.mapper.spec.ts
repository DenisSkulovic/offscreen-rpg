import { expect, test } from 'vitest';

import { toUserSummary } from './user-summary.mapper.js';

test('AN-31 AN-32 a summary is the id, the name and the sign-up time, and nothing else', () => {
  const row = {
    id: 'user-1',
    name: 'Ada',
    createdAt: new Date('2026-01-02T03:04:05.006Z'),
    email: 'ada@example.com',
  };

  const summary = toUserSummary(row);

  expect(summary).toStrictEqual({
    userId: 'user-1',
    name: 'Ada',
    createdAt: '2026-01-02T03:04:05.006Z',
  });
});
