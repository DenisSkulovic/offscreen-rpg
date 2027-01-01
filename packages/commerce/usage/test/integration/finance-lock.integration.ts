import { setTimeout as pause } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Tx } from '@offscreen/db';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { FinanceLockRepository } from '../../src/transaction/finance-lock.repository.js';
import { LockWaitOver } from '../../src/transaction/lock-wait.errors.js';
import { holdingRows } from '../fixtures/held-lock.js';
import { fundedAccount } from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});

const financeLocks = new FinanceLockRepository();
/** The wait that the caller has set for its own locks. */
const CALLERS_WAIT = '7s';

/** The account whose limits are changed: its lock needs no row. */
const ACCOUNT = '00000000-0000-4000-8000-0000000000aa';

/** Each way to take one of Usage's locks. */
const TAKE = {
  takeLock: (tx: Tx) => financeLocks.takeLock(tx),
  lockPayers: (tx: Tx, userId: string) =>
    financeLocks.lockPayers(tx, { userId }),
  shareFreezeLock: (tx: Tx) => financeLocks.shareFreezeLock(tx),
  takeFreezeLock: (tx: Tx) => financeLocks.takeFreezeLock(tx),
  takePlatformLimitsLock: (tx: Tx) => financeLocks.takePlatformLimitsLock(tx),
  takeAccountLimitsLock: (tx: Tx) =>
    financeLocks.takeAccountLimitsLock(tx, ACCOUNT),
};
const WAYS = [
  'takeLock',
  'lockPayers',
  'shareFreezeLock',
  'takeFreezeLock',
  'takePlatformLimitsLock',
  'takeAccountLimitsLock',
] as const;

/** Takes a lock in a transaction whose caller waits `CALLERS_WAIT`, and returns the wait set after it. */
async function takeAs(way: (typeof WAYS)[number], userId: string) {
  return await t.db.transaction(async (tx) => {
    await tx.execute(sql`
      SELECT
        set_config('lock_timeout', ${CALLERS_WAIT}, TRUE)
    `);
    await TAKE[way](tx, userId);
    const { rows } = await tx.execute<{ readonly wait: string }>(sql`
      SELECT
        current_setting('lock_timeout') AS wait
    `);
    return rows[0]?.wait;
  });
}

// Sits out the limit of 1 s itself, once for all the locks.
test('USG-313 each lock is given up after Usage’s limit, not the caller’s, and the error names it', async () => {
  const { userId } = await fundedAccount(t);
  const over = (error: unknown) =>
    error instanceof LockWaitOver ? error.lock : error;

  const [named, ended] = await holdingRows(
    t,
    `
      SELECT
        id,
        pg_advisory_xact_lock(714092631),
        pg_advisory_xact_lock(714092632),
        pg_advisory_xact_lock(714092633),
        pg_advisory_xact_lock(714092634, hashtext($2::uuid::text))
      FROM
        usage_account
      WHERE
        user_id = $1
      FOR UPDATE
    `,
    [userId, ACCOUNT],
    async () => {
      const waiting = Promise.all(
        WAYS.map((way) => takeAs(way, userId).catch(over)),
      );
      // Three times the limit, and less than half of the caller's.
      const giveUp = pause(3000, 'still waiting', { ref: false });
      return [await Promise.race([waiting, giveUp]), waiting] as const;
    },
  );
  await ended;

  expect(named).toStrictEqual([
    'usage',
    'payers',
    'freeze',
    'freeze',
    'platform_limits',
    'account_limits',
  ]);
});

test.each(WAYS)(
  'USG-313 after %s the caller’s own limit holds again',
  async (way) => {
    const { userId } = await fundedAccount(t);

    const wait = await takeAs(way, userId);

    expect(wait).toBe(CALLERS_WAIT);
  },
);
