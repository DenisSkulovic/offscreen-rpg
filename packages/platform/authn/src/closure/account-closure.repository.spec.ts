import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { AccountClosureRepository } from './account-closure.repository.js';

const CLOSED = Date.parse('2026-01-01T00:00:00.000Z');
const NOW = Date.parse('2026-01-31T00:00:00.000Z');

test.each([
  {
    account: 'a closed account',
    rows: [{ closed_at_ms: CLOSED, at_ms: NOW, erasure_started: true }],
    closure: {
      closedAt: new Date(CLOSED),
      at: new Date(NOW),
      erasureStarted: true,
    },
  },
  { account: 'an open account', rows: [], closure: undefined },
])(
  'AN-121 AN-122 the lock of $account tells when it was closed, the time now and whether its erasure has begun',
  async ({ rows, closure }) => {
    const { db } = scriptedDatabase([
      { statement: 'FOR UPDATE', values: ['alice'], answer: rows, times: 1 },
    ]);

    const locked = await db.transaction((tx) =>
      new AccountClosureRepository(db).lock(tx, 'alice'),
    );

    expect(locked).toStrictEqual(closure);
  },
);

test.each([
  { due: 'one is due', rows: [{ user_id: 'alice' }], claimed: 'alice' },
  { due: 'none is due', rows: [], claimed: undefined },
])(
  'AN-123 a claim names the account that it marked, when $due',
  async ({ rows, claimed }) => {
    const { db } = scriptedDatabase([
      { statement: 'SKIP LOCKED', values: [1000, 10], answer: rows, times: 1 },
    ]);

    expect(await new AccountClosureRepository(db).claimDue(1000, 10)).toBe(
      claimed,
    );
  },
);

test.each([
  { user: 'is there', rows: [{ id: 'alice' }], found: true },
  { user: 'is not there', rows: [], found: false },
])(
  'AN-125 looking for a user and deleting one tell whether it $user',
  async ({ rows, found }) => {
    const { db } = scriptedDatabase([
      {
        statement: 'DELETE FROM "user"',
        values: ['alice'],
        answer: rows,
        times: 1,
      },
      {
        statement: 'FROM "user" WHERE id',
        values: ['alice'],
        answer: rows,
        times: 1,
      },
    ]);
    const closures = new AccountClosureRepository(db);

    expect(await closures.hasUser('alice')).toBe(found);
    expect(await closures.deleteClaimedUser('alice')).toBe(found);
  },
);

test('AN-126 what is overdue is a count and the age of the oldest in seconds', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'AS oldest_age_seconds',
      values: [1000],
      answer: [{ count: 2, oldest_age_seconds: 90 }],
      times: 1,
    },
  ]);

  expect(
    await new AccountClosureRepository(db).readOverdue(1000),
  ).toStrictEqual({
    count: 2,
    oldestAgeSeconds: 90,
  });
});
