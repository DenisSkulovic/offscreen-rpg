import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import {
  createAccount,
  findAccountFreeze,
  setFreeze,
  setLimit,
} from '../fixtures/administration.js';
import {
  authorizeAttempt,
  closeOperation,
  openOperation,
  releaseAttempt,
  reserveAttempt,
  settleAttempt,
} from '../fixtures/funded.js';
import type { Mode, OpenInput } from '../fixtures/funded.js';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { freeze } from '../fixtures/freeze.js';
import { ROUTE_A, retireScoped, spend } from '../fixtures/provisional.js';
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
  usageOf,
} from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

const FROZEN = { kind: 'refused', code: 'frozen' };

function opening(accountId: string, cap: bigint, mode: Mode): OpenInput {
  return {
    taskKey: `task/${randomUUID()}`,
    mode,
    accountId,
    allocations: defaultAllocations(cap),
    maxAttempts: 1,
    deadline: tomorrow(),
    actorId: 'actor',
    purpose: 'opening',
    subjectId: null,
  };
}

async function open(
  accountId: string,
  cap: bigint,
  mode: Mode = 'scripted',
): ReturnType<typeof openOperation> {
  return await run(t.db, (tx, fin) =>
    openOperation(tx, fin, opening(accountId, cap, mode)),
  );
}

test('USG-2 USG-78 createAccount creates one account per user and never unfreezes it', async () => {
  const userId = `user-${randomUUID()}`;
  const first = await run(t.db, (tx, fin) => createAccount(tx, fin, userId));
  assert.ok(first.kind === 'account');
  await freeze(t, first.accountId);
  const again = await run(t.db, (tx, fin) => createAccount(tx, fin, userId));
  assert.deepEqual(again, first);
  assert.partialDeepStrictEqual(await findAccountFreeze(t.db, { userId }), {
    accountId: first.accountId,
    freeze: { frozen: true },
  });
});

test('USG-70 a frozen account opens nothing in either mode, and another account still does', async () => {
  const one = await fundedAccount(t);
  const other = await fundedAccount(t);
  await freeze(t, one.accountId);
  for (const mode of ['scripted', 'live'] as const) {
    assert.deepEqual(await open(one.accountId, 1n, mode), FROZEN);
  }
  assert.equal((await open(other.accountId, 1n)).kind, 'opened');
});

test('USG-70 USG-197 while the platform is frozen no account opens, reserves or authorizes in either mode, and one already sent settles', async () => {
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
      assert.equal(settled.kind, 'settled');
      await freeze(own, null, false);
      const again = await run(own.db, (tx, fin) =>
        openOperation(tx, fin, opening(accountId, 1n, mode)),
      );
      assert.equal(again.kind, 'opened', 'the freeze ended');
    }
    await assertReconciled(own.admin);
  } finally {
    await own.close();
  }
});

test('USG-198 an authorization that was already waiting when a freeze commits is refused', async () => {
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
    assert.equal(change.kind, 'set');
    return { authorization };
  });
  assert.deepEqual(await authorization, FROZEN);
});

test("USG-81 USG-291 spending in one mode never changes the other mode's totals or what may be opened", async () => {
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
  await spend(t.db, accountId, ROUTE_A, 500n);
  const live = await usageOf(t, accountId, 'live');
  assert.equal(must(live.limits[0]).settledMicrousd, 0n);
  // Each mode's own limit applies: scripted is used up, live is not.
  assert.equal((await open(accountId, 600n, 'live')).kind, 'opened');
  assert.deepEqual(await open(accountId, 1n, 'scripted'), {
    kind: 'refused',
    code: 'account_limit_exceeded',
  });
});

test('USG-8 USG-216 USG-291 lowering a limit reports a negative remaining and refuses new operations but not the work of an open one', async () => {
  const { accountId } = await fundedAccount(t, { account: 1000n });
  const op = await openBound(t.db, accountId, { cap: 600n, maxAttempts: 2 });
  await spend(t.db, accountId, ROUTE_A, 100n);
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
  // The 100 spent uses up the lowered limit.
  assert.deepEqual(await open(accountId, 1n), {
    kind: 'refused',
    code: 'account_limit_exceeded',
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
  assert.equal(settled.kind, 'settled');
  assert.deepEqual(
    await run(t.db, (tx, fin) =>
      closeOperation(tx, fin, {
        operationId: op,
        execution: 'exec-1',
        outcome: 'delivered',
      }),
    ),
    { kind: 'closed' },
  );
  // 400 is spent under a limit of 100.
  const lowered = must(
    (await usageOf(t, accountId, 'scripted')).limits.find(
      (l) => l.accountId === accountId,
    ),
  );
  assert.deepEqual(
    [lowered.limitMicrousd, lowered.remainingMicrousd],
    [100n, -300n],
  );
});

test('USG-8 under a retired limit an open operation still reserves, authorizes, releases, settles and closes', async () => {
  const { accountId } = await fundedAccount(t, { account: 1000n });
  const operationId = await openBound(t.db, accountId, { cap: 600n });
  const retired = await retireScoped(t.owner, {
    accountId,
    amountMicrousd: 1000n,
    expectedVersion: 1,
  });

  const unsent = await reserved(t.db, operationId, 200n);
  const sent = await authorized(t.db, operationId, 300n);
  const work = await run(t.db, async (tx, fin) => [
    await releaseAttempt(tx, fin, { attemptId: unsent, execution: 'exec-1' }),
    await settleAttempt(tx, fin, {
      attemptId: sent,
      outcome: { costUsd: '0.0003', effectId: `e-${randomUUID()}` },
    }),
    await closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  ]);

  assert.equal(retired.kind, 'retired');
  assert.deepEqual(work, [
    { kind: 'released' },
    { kind: 'settled', warnings: [] },
    { kind: 'closed' },
  ]);
  assert.deepEqual(await open(accountId, 1n), {
    kind: 'refused',
    code: 'account_limit_exceeded',
  });
});
