import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { FinanceLockRepository } from './finance-lock.repository.js';

test('USG-44 USG-48 Usage’s one lock is waited for at most 1 s, and then the caller’s own wait is set again', async () => {
  const { db, queries } = scriptedDatabase([
    {
      statement: "current_setting('lock_timeout')",
      values: ['1s'],
      answer: [{ previous: '7s' }],
      times: 1,
    },
    { statement: 'pg_advisory_xact_lock', values: [714_092_631], times: 1 },
    { statement: "set_config('lock_timeout'", values: ['7s'], times: 1 },
  ]);

  await db.transaction((tx) => new FinanceLockRepository().takeLock(tx));

  expect(queries().map(({ values }) => values)).toStrictEqual([
    ['1s'],
    [714_092_631],
    ['7s'],
  ]);
});

test('USG-48 a transaction that cannot read its lock setting is a defect, not a refusal', async () => {
  const { db } = scriptedDatabase([
    { statement: "current_setting('lock_timeout')", answer: [] },
  ]);

  const locking = db.transaction((tx) =>
    new FinanceLockRepository().takeLock(tx),
  );

  await expect(locking).rejects.toThrow(
    'the lock timeout setting was not read',
  );
});
