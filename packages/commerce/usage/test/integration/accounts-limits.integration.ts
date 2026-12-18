import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createAccount,
  readAccountUsage,
  setAccountEnabled,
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
import { must } from '../fixtures/must.js';
import {
  authorized,
  fundedAccount,
  openBound,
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
      capMicrousd: cap,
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

test('USG-1 lockPayer returns the enabled account and refuses a missing or disabled one', async () => {
  const { userId, accountId } = await fundedAccount(t);
  assert.deepEqual(await run(t.db, (tx, fin) => lockPayer(tx, fin, userId)), {
    status: 'payer',
    accountId,
  });
  assert.deepEqual(await run(t.db, (tx, fin) => lockPayer(tx, fin, 'nobody')), {
    status: 'denied',
    reason: 'payer_missing',
  });
  await run(t.db, (tx, fin) =>
    setAccountEnabled(tx, fin, { accountId, enabled: false }),
  );
  assert.deepEqual(await run(t.db, (tx, fin) => lockPayer(tx, fin, userId)), {
    status: 'denied',
    reason: 'payer_disabled',
  });
});

test('USG-2 createAccount creates one disabled account per user; setAccountEnabled refuses a missing account', async () => {
  const userId = `user-${randomUUID()}`;
  const first = await run(t.db, (tx, fin) => createAccount(tx, fin, userId));
  assert.equal(first.status, 'account');
  assert.equal((first as { enabled: boolean }).enabled, false);
  const again = await run(t.db, (tx, fin) => createAccount(tx, fin, userId));
  assert.deepEqual(again, first);
  const { rows } = await t.admin.query<{ n: number }>(
    'select count(*)::int as n from usage_account where user_id = $1',
    [userId],
  );
  assert.equal(must(rows[0]).n, 1);
  assert.deepEqual(
    await run(t.db, (tx, fin) =>
      setAccountEnabled(tx, fin, { accountId: randomUUID(), enabled: true }),
    ),
    { status: 'denied', reason: 'account_missing' },
  );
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

test('USG-5 USG-6 a day limit counts the settled cost opened today and every held amount, whatever its day', async () => {
  const { accountId } = await fundedAccount(t, { account: 10_000n });
  await run(t.owner, (tx, fin) =>
    setLimit(tx, fin, {
      changeId: randomUUID(),
      mode: 'scripted',
      accountId,
      window: 'day',
      amountMicrousd: 1_000n,
      expectedVersion: null,
      operatorId: 'operator',
      reason: 'test',
    }),
  );
  // Yesterday: 300 settled and 200 still held by an unsettled call.
  const settledOp = await openBound(t.db, accountId, { cap: 300n });
  const charged = await authorized(t.db, settledOp, 300n);
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId: charged,
      outcome: {
        kind: 'charged',
        costUsd: '0.0003',
        effectId: `e-${randomUUID()}`,
      },
    }),
  );
  const heldOp = await openBound(t.db, accountId, { cap: 200n });
  await authorized(t.db, heldOp, 200n);
  await t.admin.query(
    'update usage_total set day = day - 1 where account_id = $1 and day is not null',
    [accountId],
  );
  await t.admin.query(
    'update usage_operation set opened_day = opened_day - 1 where account_id = $1',
    [accountId],
  );
  const day = must(
    (await accountLimit(accountId, 'scripted')).limits.find(
      (l) => l.window === 'day',
    ),
  );
  assert.equal(day.settledMicrousd, 0n);
  assert.equal(day.heldMicrousd, 200n);
  assert.equal(day.remainingMicrousd, 800n);
  assert.deepEqual(await open(accountId, 801n), {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
  assert.equal((await open(accountId, 800n)).status, 'opened');
});

test("USG-7 a failed operation's settled cost leaves the account's limits and stays on the platform's", async () => {
  const { accountId } = await fundedAccount(t, { account: 1_000n });
  const op = await openBound(t.db, accountId, { cap: 400n, maxAttempts: 2 });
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
  assert.equal(account.settledMicrousd, 0n);
  assert.equal(
    account.heldMicrousd,
    100n,
    'the unsettled call stays held against the account',
  );
  assert.equal(platform.settledMicrousd, platformBefore.settledMicrousd);
  // A late charge of the failed operation is the platform's only.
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
    0n,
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

test('USG-10 opening refuses a missing required limit and a cap that does not fit, writing nothing', async () => {
  const userId = `user-${randomUUID()}`;
  const created = await run(t.db, (tx, fin) => createAccount(tx, fin, userId));
  assert.ok(created.status === 'account');
  const { accountId } = created;
  await run(t.db, (tx, fin) =>
    setAccountEnabled(tx, fin, { accountId, enabled: true }),
  );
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
    reason: 'limit_missing',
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
      capMicrousd: 600n,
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
      capMicrousd: 600n,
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
        amountMicrousd: amount,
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

test('USG-13 opening refuses a missing or disabled account', async () => {
  const { accountId } = await fundedAccount(t);
  assert.deepEqual(await open(randomUUID(), 1n), {
    status: 'denied',
    reason: 'payer_missing',
  });
  await run(t.db, (tx, fin) =>
    setAccountEnabled(tx, fin, { accountId, enabled: false }),
  );
  assert.deepEqual(await open(accountId, 1n), {
    status: 'denied',
    reason: 'payer_disabled',
  });
});
