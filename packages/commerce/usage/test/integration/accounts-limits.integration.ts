import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import {
  createAccount,
  readAccountUsage,
  listUsageAccounts,
  readPlatformFreeze,
  setFreeze,
  setLimit,
} from '../../src/account-administration.js';
import {
  checkHeadroom,
  closeOperation,
  lockPayer,
  openOperation,
  settleAttempt,
} from '../../src/composition/index.js';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';
import { freeze } from '../fixtures/freeze.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { must } from '../fixtures/must.js';
import {
  authorized,
  defaultAllocations,
  fundedAccount,
  openBound,
  reserved,
  run,
  setPlatformLimit,
  tomorrow,
} from '../fixtures/usage.js';

let t: TestDatabase;
before(async () => {
  t = await createTestDatabase();
});
after(async () => {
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

test('USG-1 lockPayer returns the account, frozen or not, and refuses a missing one', async () => {
  const { userId, accountId } = await fundedAccount(t);
  assert.deepEqual(await run(t.db, (tx, fin) => lockPayer(tx, fin, userId)), {
    status: 'payer',
    accountId,
  });
  assert.deepEqual(await run(t.db, (tx, fin) => lockPayer(tx, fin, 'nobody')), {
    status: 'denied',
    reason: 'payer_missing',
  });
  await freeze(t, accountId);
  assert.equal(
    (await run(t.db, (tx, fin) => lockPayer(tx, fin, userId))).status,
    'payer',
    'the freeze is not consulted',
  );
});

test('USG-2 createAccount creates one account per user and never unfreezes it', async () => {
  const userId = `user-${randomUUID()}`;
  const first = await run(t.db, (tx, fin) => createAccount(tx, fin, userId));
  assert.ok(first.status === 'account');
  await freeze(t, first.accountId);
  const again = await run(t.db, (tx, fin) => createAccount(tx, fin, userId));
  assert.deepEqual(again, first);
  assert.equal(
    (await accountLimit(first.accountId, 'live')).freeze.account?.frozen,
    true,
  );
});

test('USG-69 setFreeze versions and records each change, replays by identity and refuses a stale version', async () => {
  const { accountId, userId } = await fundedAccount(t);
  const input = {
    changeId: randomUUID(),
    accountId,
    frozen: true,
    expectedVersion: null,
    operatorId: 'operator',
    reason: 'runaway story',
  };
  const set = (change: Parameters<typeof setFreeze>[2]) =>
    run(t.owner, (tx, fin) => setFreeze(tx, fin, change));
  assert.deepEqual(await set(input), { status: 'set', version: 1 });
  assert.deepEqual(await set(input), { status: 'existing', version: 1 });
  assert.deepEqual(await set({ ...input, frozen: false }), {
    status: 'conflict',
  });
  assert.deepEqual(await set({ ...input, changeId: randomUUID() }), {
    status: 'denied',
    reason: 'version_mismatch',
  });
  assert.deepEqual(
    await set({ ...input, changeId: randomUUID(), accountId: randomUUID() }),
    { status: 'denied', reason: 'account_missing' },
  );
  await freeze(t, accountId, false);
  const usage = await readAccountUsage(t.db, { userId, mode: 'live' });
  assert.ok(usage.status === 'account');
  assert.equal(usage.freeze.platform, null);
  assert.equal(usage.freeze.account?.version, 2);
  assert.equal(usage.freeze.account.frozen, false);
  assert.equal(usage.freeze.account.operatorId, 'operator');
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
      amountMicrousd: 500n,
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
  assert.equal((await open(accountId, 500n, 'live')).status, 'opened');
  assert.deepEqual(await open(accountId, 1n, 'live'), {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
});

test('USG-4 setLimit sets an absolute amount against the current version, replays by change id and records each change', async () => {
  const { accountId } = await fundedAccount(t, { account: 100n });
  const set = (
    amount: bigint,
    expectedVersion: number | null,
    changeId = randomUUID(),
    target = accountId,
  ) =>
    run(t.owner, (tx, fin) =>
      setLimit(tx, fin, {
        changeId,
        mode: 'scripted',
        accountId: target,
        window: 'lifetime',
        amountMicrousd: amount,
        expectedVersion,
        operatorId: 'operator-7',
        reason: 'raise',
      }),
    );
  const changeId = randomUUID();
  assert.deepEqual(await set(300n, 1, changeId), { status: 'set', version: 2 });
  assert.deepEqual(await set(300n, 1, changeId), {
    status: 'existing',
    version: 2,
  });
  assert.deepEqual(await set(301n, 1, changeId), { status: 'conflict' });
  assert.deepEqual(await set(900n, 1), {
    status: 'denied',
    reason: 'version_mismatch',
  });
  assert.deepEqual(await set(900n, null), {
    status: 'denied',
    reason: 'version_mismatch',
  });
  assert.deepEqual(await set(900n, null, randomUUID(), randomUUID()), {
    status: 'denied',
    reason: 'account_missing',
  });
  const usage = await accountLimit(accountId, 'scripted');
  assert.equal(must(usage.limits[0]).limitMicrousd, 300n);
  assert.equal(must(usage.limits[0]).version, 2);
  const { rows } = await t.admin.query(
    `select c.version, c.previous_microusd::text as previous, c.amount_microusd::text as amount, c.operator_id, c.reason
     from usage_limit_change c join usage_limit l on l.id = c.limit_id
     where l.account_id = $1 order by c.version`,
    [accountId],
  );
  assert.deepEqual(rows, [
    {
      version: 1,
      previous: null,
      amount: '100',
      operator_id: 'operator',
      reason: 'test',
    },
    {
      version: 2,
      previous: '100',
      amount: '300',
      operator_id: 'operator-7',
      reason: 'raise',
    },
  ]);
});

test("USG-7 a failed operation's settled cost counts against the account's limits and the platform's, and a released reservation costs nothing", async () => {
  const { accountId } = await fundedAccount(t, { account: 1_000n });
  const op = await openBound(t.db, accountId, { cap: 400n, maxAttempts: 3 });
  // Never sent: the closure releases it, and it costs nothing.
  await reserved(t.db, op, 100n);
  const charged = await authorized(t.db, op, 100n);
  const pending = await authorized(t.db, op, 100n);
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId: charged,
      outcome: {
        kind: 'charged',
        costUsd: '0.0001',
        effectId: `e-${randomUUID()}`,
      },
    }),
  );
  const platformBefore = must(
    (await accountLimit(accountId, 'scripted')).limits.find(
      (l) => l.accountId === null && l.window === 'lifetime',
    ),
  );
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId: op,
      execution: 'exec-1',
      outcome: 'failed',
    }),
  );
  const usage = await accountLimit(accountId, 'scripted');
  const account = must(usage.limits.find((l) => l.accountId !== null));
  const platform = must(
    usage.limits.find((l) => l.accountId === null && l.window === 'lifetime'),
  );
  assert.equal(account.settledMicrousd, 100n);
  assert.equal(
    account.heldMicrousd,
    100n,
    'the unsettled call stays held against the account',
  );
  assert.equal(account.countedMicrousd, 200n);
  assert.equal(platform.settledMicrousd, platformBefore.settledMicrousd);
  // A late charge of the failed operation counts against both as well.
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId: pending,
      outcome: {
        kind: 'charged',
        costUsd: '0.0001',
        effectId: `e-${randomUUID()}`,
      },
    }),
  );
  const late = await accountLimit(accountId, 'scripted');
  assert.equal(
    must(late.limits.find((l) => l.accountId !== null)).countedMicrousd,
    200n,
  );
  assert.equal(
    must(late.limits.find((l) => l.accountId !== null)).settledMicrousd,
    200n,
  );
  assert.equal(
    must(
      late.limits.find((l) => l.accountId === null && l.window === 'lifetime'),
    ).settledMicrousd,
    platformBefore.settledMicrousd + 100n,
  );
});

test('USG-8 lowering a limit refuses new operations but not the work of an open one', async () => {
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
  assert.deepEqual(await open(accountId, 1n), {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
  const attemptId = await authorized(t.db, op, 300n);
  const settled = await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: {
        kind: 'charged',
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

test('USG-10 opening refuses an account without an allowance and a cap that does not fit, writing nothing', async () => {
  const userId = `user-${randomUUID()}`;
  const created = await run(t.db, (tx, fin) => createAccount(tx, fin, userId));
  assert.ok(created.status === 'account');
  const { accountId } = created;
  const count = async () =>
    must(
      (
        await t.admin.query<{ n: number }>(
          'select count(*)::int as n from usage_operation where account_id = $1',
          [accountId],
        )
      ).rows[0],
    ).n;
  assert.deepEqual(await open(accountId, 1n), {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
  await run(t.owner, (tx, fin) =>
    setLimit(tx, fin, {
      changeId: randomUUID(),
      mode: 'scripted',
      accountId,
      window: 'lifetime',
      amountMicrousd: 100n,
      expectedVersion: null,
      operatorId: 'operator',
      reason: 'test',
    }),
  );
  assert.deepEqual(await open(accountId, 101n), {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
  try {
    // Other tests already count against the platform today; leave exactly 50 of room.
    const counted = must(
      (await accountLimit(accountId, 'scripted')).limits.find(
        (l) => l.accountId === null && l.window === 'day',
      ),
    ).countedMicrousd;
    await setPlatformLimit(t, 'scripted', 'day', counted + 50n);
    assert.deepEqual(await open(accountId, 51n), {
      status: 'denied',
      reason: 'platform_limit_exceeded',
    });
    assert.equal(await count(), 0);
    assert.equal((await open(accountId, 50n)).status, 'opened');
  } finally {
    await setPlatformLimit(t, 'scripted', 'day', 1_000_000_000n);
  }
});

test('USG-12 operations opened in one transaction see each other; checkHeadroom writes nothing', async () => {
  const { accountId } = await fundedAccount(t, { account: 1_000n });
  const both = await run(t.db, async (tx, fin) => {
    const first = await openOperation(tx, fin, {
      taskKey: `task/${randomUUID()}`,
      mode: 'scripted',
      accountId,
      allocations: defaultAllocations(600n),
      maxAttempts: 1,
      deadline: tomorrow(),
      actorId: 'actor',
      purpose: 'a',
      storyId: null,
    });
    const second = await openOperation(tx, fin, {
      taskKey: `task/${randomUUID()}`,
      mode: 'scripted',
      accountId,
      allocations: defaultAllocations(600n),
      maxAttempts: 1,
      deadline: tomorrow(),
      actorId: 'actor',
      purpose: 'b',
      storyId: null,
    });
    return [first.status, second];
  });
  assert.deepEqual(both, [
    'opened',
    { status: 'denied', reason: 'account_limit_exceeded' },
  ]);
  const check = (amount: bigint) =>
    run(t.db, (tx, fin) =>
      checkHeadroom(tx, fin, {
        accountId,
        mode: 'scripted',
        allocations: defaultAllocations(amount),
      }),
    );
  assert.deepEqual(await check(400n), { status: 'ok' });
  assert.deepEqual(await check(401n), {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
  assert.equal(
    must((await accountLimit(accountId, 'scripted')).limits[0]).countedMicrousd,
    600n,
  );
});

test('USG-13 opening refuses a missing account, and a frozen one as frozen', async () => {
  const { accountId } = await fundedAccount(t);
  assert.deepEqual(await open(randomUUID(), 1n), {
    status: 'denied',
    reason: 'payer_missing',
  });
  await freeze(t, accountId);
  assert.deepEqual(await open(accountId, 1n), {
    status: 'denied',
    reason: 'frozen',
  });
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
