import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import {
  createAccount,
  readAccountUsage,
  listUsageAccounts,
  readPlatformFreeze,
  setLimit,
} from '../fixtures/administration.js';
import {
  closeOperation,
  openOperation,
  settleAttempt,
} from '../fixtures/funded.js';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { freeze } from '../fixtures/freeze.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { must } from '../fixtures/must.js';
import {
  authorized,
  defaultAllocations,
  fundedAccount,
  openBound,
  run,
  setPlatformLimit,
  tomorrow,
} from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

const open = (
  accountId: string,
  cap: bigint,
  mode: 'scripted' | 'live' = 'scripted',
) =>
  run(t.db, (tx, fin) =>
    openOperation(tx, fin, {
      taskKey: `task/${randomUUID()}`,
      mode,
      accountId,
      allocations: defaultAllocations(cap),
      maxAttempts: 1,
      deadline: tomorrow(),
      actorId: 'actor',
      purpose: 'opening',
      storyId: null,
    }),
  );

const accountLimit = async (accountId: string, mode: 'scripted' | 'live') => {
  const usage = await readAccountUsage(t.db, {
    userId: must(
      (
        await t.admin.query<{ user_id: string }>(
          'select user_id from usage_account where id = $1',
          [accountId],
        )
      ).rows[0],
    ).user_id,
    mode,
  });
  assert.ok(usage.status === 'account');
  return usage;
};

test('USG-2 createAccount creates one account per user and never unfreezes it', async () => {
  const userId = `user-${randomUUID()}`;
  const first = await run(t.db, (tx, fin) => createAccount(tx, fin, userId));
  assert.ok(first.status === 'account');
  await freeze(t, first.accountId);
  const again = await run(t.db, (tx, fin) => createAccount(tx, fin, userId));
  assert.deepEqual(again, first);
  const { freeze: state } = await accountLimit(first.accountId, 'live');
  assert.partialDeepStrictEqual(state, { frozen: true });
});

test('USG-70 a frozen account or platform opens nothing, in either mode, and leaves the others alone', async () => {
  const one = await fundedAccount(t);
  const other = await fundedAccount(t);
  await freeze(t, one.accountId);
  for (const mode of ['scripted', 'live'] as const) {
    assert.deepEqual(await open(one.accountId, 1n, mode), {
      status: 'denied',
      reason: 'frozen',
    });
  }
  assert.equal((await open(other.accountId, 1n)).status, 'opened');
  await freeze(t, null);
  assert.deepEqual(await open(other.accountId, 1n), {
    status: 'denied',
    reason: 'frozen',
  });
  assert.equal((await readPlatformFreeze(t.db))?.frozen, true);
  await freeze(t, null, false);
  assert.equal((await open(other.accountId, 1n)).status, 'opened');
});

test("USG-3 spending in one mode never changes the other mode's totals or headroom", async () => {
  const { accountId } = await fundedAccount(t, { account: 500n });
  await run(t.owner, (tx, fin) =>
    setLimit(tx, fin, {
      changeId: randomUUID(),
      mode: 'live',
      accountId,
      window: 'lifetime',
      amountMicrousd: 600n,
      expectedVersion: null,
      operatorId: 'operator',
      reason: 'test',
    }),
  );
  await setPlatformLimit(t, 'live', 'lifetime', 1_000_000_000n);
  await setPlatformLimit(t, 'live', 'day', 1_000_000_000n);
  assert.equal((await open(accountId, 500n, 'scripted')).status, 'opened');
  const live = await accountLimit(accountId, 'live');
  assert.equal(must(live.limits[0]).countedMicrousd, 0n);
  // Each mode's own limit applies: scripted's 500 would refuse this.
  assert.equal((await open(accountId, 600n, 'live')).status, 'opened');
  assert.deepEqual(await open(accountId, 1n, 'live'), {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
});

test('USG-8 USG-36 lowering a limit reports a negative remaining and refuses new operations but not the work of an open one', async () => {
  const { accountId } = await fundedAccount(t, { account: 1_000n });
  const op = await openBound(t.db, accountId, { cap: 600n, maxAttempts: 2 });
  await run(t.owner, (tx, fin) =>
    setLimit(tx, fin, {
      changeId: randomUUID(),
      mode: 'scripted',
      accountId,
      window: 'lifetime',
      amountMicrousd: 100n,
      expectedVersion: 1,
      operatorId: 'operator',
      reason: 'lower',
    }),
  );
  // The open operation's 600 stays counted under the limit of 100.
  const lowered = must(
    (await accountLimit(accountId, 'scripted')).limits.find(
      (l) => l.accountId === accountId,
    ),
  );
  assert.deepEqual(
    [lowered.limitMicrousd, lowered.remainingMicrousd],
    [100n, -500n],
  );
  assert.deepEqual(await open(accountId, 1n), {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
  const attemptId = await authorized(t.db, op, 300n);
  const settled = await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: {
        costUsd: '0.0003',
        effectId: `e-${randomUUID()}`,
      },
    }),
  );
  assert.equal(settled.status, 'settled');
  assert.deepEqual(
    await run(t.db, (tx, fin) =>
      closeOperation(tx, fin, {
        operationId: op,
        execution: 'exec-1',
        outcome: 'delivered',
      }),
    ),
    { status: 'closed' },
  );
});

test('USG-71 lists accounts by user identifier with their freeze, allowances and spending, a page at a time', async () => {
  const funded = await fundedAccount(t, { account: 5_000n });
  await freeze(t, funded.accountId);
  const all: string[] = [];
  let after: string | null = null;
  for (;;) {
    const page = await listUsageAccounts(t.db, { after, limit: 2 });
    all.push(...page.map((row) => row.userId));
    const mine = page.find((row) => row.userId === funded.userId);
    if (mine) {
      assert.equal(mine.frozen, true);
      assert.deepEqual(mine.modes.scripted, {
        allowanceMicrousd: 5_000n,
        spentMicrousd: 0n,
        provisionalMicrousd: 0n,
      });
      assert.ok(Date.parse(mine.createdAt) > 0);
    }
    if (page.length < 2) {
      break;
    }
    after = page[1]?.userId ?? null;
  }
  const { rows } = await t.admin.query<{ user_id: string }>(
    'select user_id from usage_account order by user_id collate "C"',
  );
  assert.deepEqual(
    all,
    rows.map((row) => row.user_id),
  );
});
