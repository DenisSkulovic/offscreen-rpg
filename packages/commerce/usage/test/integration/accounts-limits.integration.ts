import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import {
  createAccount,
  readAccountUsage,
  listUsageAccounts,
  setFreeze,
  setLimit,
} from '../fixtures/administration.js';
import {
  authorizeAttempt,
  closeOperation,
  correctAttempt,
  openOperation,
  reserveAttempt,
  settleAttempt,
  type Mode,
  type OpenInput,
} from '../fixtures/funded.js';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { freeze } from '../fixtures/freeze.js';
import {
  ROUTE_A,
  ROUTE_IMAGE,
  retireScoped,
  setScoped,
  spend,
} from '../fixtures/provisional.js';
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
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

const FROZEN = { status: 'denied', reason: 'frozen' };

const opening = (accountId: string, cap: bigint, mode: Mode): OpenInput => ({
  taskKey: `task/${randomUUID()}`,
  mode,
  accountId,
  allocations: defaultAllocations(cap),
  maxAttempts: 1,
  deadline: tomorrow(),
  actorId: 'actor',
  purpose: 'opening',
  storyId: null,
});

const open = (accountId: string, cap: bigint, mode: Mode = 'scripted') =>
  run(t.db, (tx, fin) => openOperation(tx, fin, opening(accountId, cap, mode)));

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

test('USG-70 a frozen account opens nothing in either mode, and another account still does', async () => {
  const one = await fundedAccount(t);
  const other = await fundedAccount(t);
  await freeze(t, one.accountId);
  for (const mode of ['scripted', 'live'] as const) {
    assert.deepEqual(await open(one.accountId, 1n, mode), FROZEN);
  }
  assert.equal((await open(other.accountId, 1n)).status, 'opened');
});

test('USG-70 while the platform is frozen no account opens, reserves or authorizes in either mode, and one already sent settles', async () => {
  const own = await createTestDatabase();
  try {
    for (const mode of ['scripted', 'live'] as const) {
      const { accountId } = await fundedAccount(own, { mode });
      const operationId = await openBound(own.db, accountId, { mode });
      const sent = await authorized(own.db, operationId, 100n);
      const waiting = await reserved(own.db, operationId, 100n);
      const reserve = {
        operationId,
        execution: 'exec-1',
        attemptKey: 'late',
        source: 'llm',
        provider: 'openrouter',
        item: 'model-a',
        amountMicrousd: 1n,
      };
      await freeze(own, null);
      const refused = await run(own.db, async (tx, fin) => [
        await openOperation(tx, fin, opening(accountId, 1n, mode)),
        await reserveAttempt(tx, fin, reserve),
        await authorizeAttempt(tx, fin, {
          attemptId: waiting,
          execution: 'exec-1',
        }),
      ]);
      assert.deepEqual(refused, [FROZEN, FROZEN, FROZEN], mode);
      const settled = await run(own.db, (tx, fin) =>
        settleAttempt(tx, fin, {
          attemptId: sent,
          outcome: { costUsd: '0.0001', effectId: `e-${randomUUID()}` },
        }),
      );
      assert.equal(settled.status, 'settled');
      await freeze(own, null, false);
      const again = await run(own.db, (tx, fin) =>
        openOperation(tx, fin, opening(accountId, 1n, mode)),
      );
      assert.equal(again.status, 'opened', 'the freeze ended');
    }
    await assertReconciled(own.admin);
  } finally {
    await own.close();
  }
});

test('USG-70 an authorization that was already waiting when a freeze commits is refused', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const attemptId = await reserved(t.db, operationId, 100n);
  // The authorization begins before the freeze commits, and gets the lock only after it.
  const { authorization } = await run(t.owner, async (tx, fin) => {
    const authorization = run(t.db, (waitingTx, waitingFin) =>
      authorizeAttempt(waitingTx, waitingFin, {
        attemptId,
        execution: 'exec-1',
      }),
    );
    await t.waitUntilBlocked();
    const change = await setFreeze(tx, fin, {
      changeId: randomUUID(),
      accountId,
      frozen: true,
      expectedVersion: null,
      operatorId: 'operator',
      reason: 'test',
    });
    assert.equal(change.status, 'set');
    return { authorization };
  });
  assert.deepEqual(await authorization, FROZEN);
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

test('USG-71 accounts are listed by user identifier, a page at a time', async () => {
  const own = await createTestDatabase();
  try {
    // Names that byte order and a language's order sort differently.
    const names = ['b', 'A', 'a-1', 'a1', 'B', 'a'];
    for (const name of names) {
      await run(own.db, (tx, fin) => createAccount(tx, fin, name));
    }
    const listed: string[] = [];
    let page;
    do {
      const after = listed.at(-1) ?? null;
      page = await listUsageAccounts(own.db, { after, limit: 2 });
      listed.push(...page.map((row) => row.userId));
    } while (page.length === 2);
    assert.deepEqual([...listed].sort(), [...names].sort());
  } finally {
    await own.close();
  }
});

test('USG-71 an account is listed with its freeze, its allowance and all it spent, never a narrower limit or scope', async () => {
  const { userId, accountId } = await fundedAccount(t, { account: 5_000n });
  // In the other mode it has narrower limits only, and an allowance that was retired.
  const live = { accountId, mode: 'live', amountMicrousd: 4_000n } as const;
  for (const narrower of [
    { window: 'month' },
    { scope: { source: 'llm' } },
    { scope: { provider: 'openrouter' } },
    {},
  ]) {
    await setScoped(t.owner, { ...live, ...narrower });
  }
  await retireScoped(t.owner, { ...live, expectedVersion: 1 });
  await spend(t.db, accountId, ROUTE_A, 300n);
  await spend(t.db, accountId, ROUTE_IMAGE, 200n);
  await freeze(t, accountId);
  const listed = (
    await listUsageAccounts(t.db, { after: null, limit: 100 })
  ).find((row) => row.userId === userId);
  assert.partialDeepStrictEqual(listed, {
    frozen: true,
    modes: {
      scripted: {
        allowanceMicrousd: 5_000n,
        spentMicrousd: 500n,
        provisionalMicrousd: 0n,
      },
      live: {
        allowanceMicrousd: null,
        spentMicrousd: 0n,
        provisionalMicrousd: 0n,
      },
    },
  });
  assert.ok(Date.parse(must(listed).createdAt) > 0);
});

test('USG-36 an account’s limits and its estimates are read as of one moment, though a correction commits between', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const attemptId = await authorized(t.db, operationId, 200n);
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: {
        costUsd: '0.0002',
        effectId: `e-${randomUUID()}`,
        basis: 'estimated',
      },
    }),
  );
  // The read counts the limits, then waits here for the attempts while the estimate is corrected.
  const { reading } = await run(t.owner, async (tx, fin) => {
    await tx.execute(sql`lock table usage_attempt in access exclusive mode`);
    const reading = accountLimit(accountId, 'scripted');
    await t.waitUntilBlocked();
    const corrected = await correctAttempt(tx, fin, {
      attemptId,
      costUsd: '0.00005',
    });
    assert.equal(corrected.status, 'corrected');
    return { reading };
  });
  const seen = async (usage: ReturnType<typeof accountLimit>) => {
    const { limits, provisionalMicrousd } = await usage;
    const own = must(limits.find((l) => l.accountId === accountId));
    return [own.settledMicrousd, provisionalMicrousd];
  };
  assert.deepEqual(await seen(reading), [200n, 200n]);
  assert.deepEqual(await seen(accountLimit(accountId, 'scripted')), [50n, 0n]);
});
