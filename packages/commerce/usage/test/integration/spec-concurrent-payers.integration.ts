// People who spend at the same time do not wait for each other (USG-301 to USG-316). A case of what is
// accepted and not built is an expected failure; USG-308, USG-67 and USG-88 are kept today by Usage's one
// lock and must stay when it goes. Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { freeze } from '../fixtures/freeze.js';
import {
  authorizeAttempt,
  bindExecution,
  claimReconciliations,
  closeOperation,
  correctAttempt,
  financeTransaction,
  releaseAttempt,
  reserveAttempt,
  settleAttempt,
} from '../fixtures/funded.js';
import { hold, holdingRows, meetHeld, waits } from '../fixtures/held-lock.js';
import type { Change } from '../fixtures/held-lock.js';
import {
  ROUTE_A,
  ROUTE_B,
  alloc,
  authorizeRoute,
  entries,
  limitInput,
  open,
  openBoundTo,
  opening,
  operation,
  operationIdOf,
  reserveRoute,
  rows,
  setScoped,
  settleCost,
  spend,
} from '../fixtures/provisional.js';
import type { Result } from '../fixtures/provisional.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { fundedAccount, run, setPlatformLimit } from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});

async function ownDatabase(body: (own: TestDatabase) => Promise<void>) {
  const own = await createTestDatabase();
  try {
    await body(own);
  } finally {
    await own.close();
  }
}

/** A call of `payer` that is authorized and unsettled. */
async function inFlight(payer: string, db = t.db): Promise<string> {
  const operationId = await openBoundTo(db, payer, [alloc(ROUTE_A, 100n)]);
  return await authorizeRoute(db, operationId, ROUTE_A, 100n);
}

async function reservedCall(payer: string, db = t.db): Promise<string> {
  const operationId = await openBoundTo(db, payer, [alloc(ROUTE_A, 100n)]);
  const { attemptId } = await reserveRoute(db, operationId, ROUTE_A, 100n);
  assert.ok(typeof attemptId === 'string');
  return attemptId;
}

function settling(
  attemptId: string,
  effectId: string | null = null,
  basis: 'reported' | 'estimated' = 'reported',
) {
  return ((tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: { costUsd: '0.00001', effectId, basis },
    })) satisfies Change;
}

function authorizing(attemptId: string) {
  return ((tx, fin) =>
    authorizeAttempt(tx, fin, {
      attemptId,
      execution: 'exec-1',
    })) satisfies Change;
}

function opens(payer: string): Change<{ kind: string }> {
  const openOperation = operation(entries.composition, 'openOperation');
  const input = opening(payer, [alloc(ROUTE_A, 100n)]);
  return (tx, fin) => openOperation(tx, fin, input);
}

/** Each change of money a payer makes, made ready and not yet run. */
const CHANGES: Readonly<
  Record<string, (payer: string) => Promise<Change<{ kind: string }>>>
> = {
  open: (payer) => Promise.resolve(opens(payer)),
  bind: async (payer) => {
    const operationId = operationIdOf(
      await open(t.db, opening(payer, [alloc(ROUTE_A, 100n)])),
    );
    return (tx, fin) =>
      bindExecution(tx, fin, { operationId, execution: 'exec-1' });
  },
  reserve: async (payer) => {
    const operationId = await openBoundTo(t.db, payer, [alloc(ROUTE_B, 100n)]);
    return (tx, fin) =>
      reserveAttempt(tx, fin, {
        operationId,
        execution: 'exec-1',
        attemptKey: 'call-1',
        ...ROUTE_B,
        amountMicrousd: 10n,
      });
  },
  authorize: async (payer) => authorizing(await reservedCall(payer)),
  release: async (payer) => {
    const attemptId = await reservedCall(payer);
    return (tx, fin) =>
      releaseAttempt(tx, fin, { attemptId, execution: 'exec-1' });
  },
  settle: async (payer) => settling(await inFlight(payer)),
  correct: async (payer) => {
    const attemptId = await inFlight(payer);
    await run(t.db, settling(attemptId, `gen-${attemptId}`, 'estimated'));
    return (tx, fin) =>
      correctAttempt(tx, fin, { attemptId, costUsd: '0.000005' });
  },
  close: async (payer) => {
    const operationId = await openBoundTo(t.db, payer, [alloc(ROUTE_A, 100n)]);
    return (tx, fin) =>
      closeOperation(tx, fin, {
        operationId,
        execution: 'exec-1',
        outcome: 'failed',
      });
  },
};

/** One change, held uncommitted, against every change. */
async function meetsEvery(firstName: string, payers: 1 | 2): Promise<void> {
  const makeFirst = CHANGES[firstName];
  assert.ok(makeFirst);
  for (const [nextName, makeNext] of Object.entries(CHANGES)) {
    const { accountId } = await fundedAccount(t);
    const other = payers === 1 ? accountId : (await fundedAccount(t)).accountId;
    const first: Change<{ kind: string }> = await makeFirst(accountId);
    const next = await makeNext(other);
    const { waited, result } = await meetHeld(t, first, () => run(t.db, next));
    const pair = `${firstName} then ${nextName}`;
    assert.notEqual(result.kind, 'refused', pair);
    if (payers === 2) {
      assert.equal(waited, false, `${pair}: waited for the other payer`);
    }
  }
  await assertReconciled(t.admin);
}

test.fails(
  'USG-301 a change of a payer waits for that payer’s locked row',
  async () => {
    const { accountId } = await fundedAccount(t);
    const attemptId = await inFlight(accountId);
    const [waited, settled] = await holdingRows(
      t,
      `
      SELECT
        1
      FROM
        usage_account
      WHERE
        id = $1
      FOR NO KEY UPDATE
    `,
      [accountId],
      async () => {
        const call = run(t.db, settling(attemptId));
        return [await waits(t, call), call] as const;
      },
    );
    await settled;
    assert.equal(waited, true);
  },
);

test.todo(
  'USG-302 two transactions that name the same two payers in opposite order both commit',
);
test.todo(
  'USG-303 a body that changes an operation of a payer that was not locked throws and writes nothing',
);
test.todo(
  'USG-304 a payer that appears among the named operations after the locks is locked before the body runs',
);

test.fails(
  'USG-305 a settlement held uncommitted delays no start, choice or settlement of another payer',
  async () => {
    const [busy, other] = [await fundedAccount(t), await fundedAccount(t)];
    const held = await inFlight(busy.accountId);
    const theirs = await inFlight(other.accountId);
    const reservation = await reservedCall(other.accountId);
    const theirChanges: Change<{ kind: string }>[] = [
      opens(other.accountId),
      authorizing(reservation),
      settling(theirs),
    ];
    for (const next of theirChanges) {
      const { waited } = await meetHeld(t, settling(held), () =>
        run(t.db, next),
      );
      assert.equal(waited, false);
    }
  },
);

test.each(Object.keys(CHANGES))(
  'USG-306 %s and any change of the same payer meet without a deadlock, and the totals equal the records',
  async (first) => {
    await meetsEvery(first, 1);
  },
);

test.fails.each(Object.keys(CHANGES))(
  'USG-306 %s and any change of another payer run at once, and the totals equal the records',
  async (first) => {
    await meetsEvery(first, 2);
  },
);

test.fails(
  'USG-307 a body that has settled a call opens no operation',
  async () => {
    const { accountId } = await fundedAccount(t);
    const attemptId = await inFlight(accountId);
    await assert.rejects(
      financeTransaction(t.db, async (tx, fin) => {
        await settling(attemptId)(tx, fin);
        await opens(accountId)(tx, fin);
      }),
    );
  },
);

test('USG-308 USG-198 a platform freeze waits for the authorization under way, and one begun while it waits is refused', async () => {
  await ownDatabase(async (own) => {
    const [first, second] = [
      await fundedAccount(own),
      await fundedAccount(own),
    ];
    const granted = await reservedCall(first.accountId, own.db);
    const late = await reservedCall(second.accountId, own.db);
    const commit = await hold(own.db, authorizing(granted));
    const frozen = freeze(own, null);
    let refused: Promise<unknown>;
    try {
      await own.waitUntilBlocked(1);
      refused = run(own.db, authorizing(late));
      await own.waitUntilBlocked(2);
    } finally {
      await commit();
    }
    assert.equal((await frozen).kind, 'set');
    assert.deepEqual(await refused, { kind: 'refused', code: 'frozen' });
  });
});

test.fails(
  'USG-309 a change of a platform limit does not wait for a payer’s transaction',
  async () => {
    await ownDatabase(async (own) => {
      const { accountId } = await fundedAccount(own);
      const attemptId = await inFlight(accountId, own.db);
      const { waited } = await meetHeld(own, settling(attemptId), () =>
        setPlatformLimit(own, 'scripted', 'lifetime', 5_000_000n),
      );
      assert.equal(waited, false);
    });
  },
);

test('USG-67 USG-88 platform limits set at once stop at 32, and one change sent twice at once is recorded once', async () => {
  await ownDatabase(async (own) => {
    await fundedAccount(own);
    const platform = { accountId: null, amountMicrousd: 1000n };
    const model = (n: number) => ({ ...ROUTE_A, item: `model-${String(n)}` });
    // With the lifetime and the day limit of the funding, 31 are active.
    for (let n = 0; n < 29; n += 1) {
      await setScoped(own.owner, { ...platform, scope: model(n) });
    }
    const two = await Promise.all(
      [29, 30].map((n) =>
        setScoped(own.owner, { ...platform, scope: model(n) }),
      ),
    );
    assert.deepEqual(two.map(answerOf).sort(), ['limit_bound', 'set']);
    const change = limitInput({
      ...platform,
      scope: model(0),
      expectedVersion: 1,
    });
    const setLimit = operation(entries.administration, 'setLimit');
    const twice = await Promise.all(
      [1, 2].map(() => run(own.owner, (tx, fin) => setLimit(tx, fin, change))),
    );
    assert.deepEqual(twice.map(answerOf).sort(), ['existing', 'set']);
  });
});

function answerOf(result: Result | { kind: string; code?: string }): string {
  return 'code' in result ? String(result.code) : result.kind;
}

test.fails(
  'USG-310 a platform total is kept in parts whose sum is the total',
  async () => {
    await ownDatabase(async (own) => {
      for (let n = 0; n < 8; n += 1) {
        const { accountId } = await fundedAccount(own);
        await spend(own.db, accountId, ROUTE_A, 10n);
      }
      const [total] = await rows<{ parts: number; settled: string }>(
        own.admin,
        `
        SELECT
          count(*)::int AS parts,
          sum(settled_microusd)::text AS settled
        FROM
          usage_meter
        WHERE
          mode = 'scripted'
          AND account_id IS NULL
          AND source IS NULL
          AND provider IS NULL
          AND item IS NULL
      `,
      );
      assert.equal(total?.settled, '80');
      assert.ok(total.parts > 1 && total.parts <= 16, String(total.parts));
    });
  },
);

test.todo(
  'USG-311 a cost booked before the platform’s parts is corrected downwards after them',
);

test.fails(
  'USG-312 a settlement does not wait for another transaction that records the same identity',
  async () => {
    const [one, two] = [await fundedAccount(t), await fundedAccount(t)];
    const first = await inFlight(one.accountId);
    const second = await inFlight(two.accountId);
    const effectId = `gen-${first}`;
    const { waited, result } = await meetHeld(
      t,
      settling(first, effectId),
      () => run(t.db, settling(second, effectId)),
    );
    assert.equal(waited, false);
    assert.deepEqual(result, { kind: 'settled', warnings: ['effect_claimed'] });
  },
);

test.fails(
  'USG-313 a settlement that waits for the platform’s totals is refused busy, and nothing is written',
  async () => {
    const { accountId } = await fundedAccount(t);
    await spend(t.db, accountId, ROUTE_A, 10n);
    const attemptId = await inFlight(accountId);
    const [answer, settled] = await holdingRows(
      t,
      `
      SELECT
        1
      FROM
        usage_meter
      WHERE
        account_id IS NULL
      FOR UPDATE
    `,
      [],
      async () => {
        const call = financeTransaction(t.db, settling(attemptId));
        // Three times the bound of 1 s: a wait without a bound is still waiting then.
        const giveUp = pause(3000, 'still waiting', { ref: false });
        return [await Promise.race([call, giveUp]), call] as const;
      },
    );
    await settled;
    assert.deepEqual(answer, { kind: 'refused', code: 'busy' });
  },
);

test.fails(
  'USG-314 a claim passes over an attempt that another transaction holds',
  async () => {
    const { accountId } = await fundedAccount(t);
    const [held, free] = [
      await inFlight(accountId),
      await inFlight(accountId),
    ] as const;
    for (const attemptId of [held, free]) {
      await settleCost(t.db, attemptId, '0.00001');
      await t.admin.query(
        `
        UPDATE usage_attempt
        SET
          cost_basis = 'estimated',
          reconcile_after = now()
        WHERE
          id = $1
      `,
        [attemptId],
      );
    }
    const [waited, claim] = await holdingRows(
      t,
      `
      SELECT
        1
      FROM
        usage_attempt
      WHERE
        id = $1
      FOR UPDATE
    `,
      [held],
      async () => {
        const call = run(t.db, (tx, fin) =>
          claimReconciliations(tx, fin, {
            provider: ROUTE_A.provider,
            limit: 100,
            claimSeconds: 60,
          }),
        );
        return [await waits(t, call), call] as const;
      },
    );
    const claimed = await claim;
    assert.equal(waited, false);
    assert.ok(claimed.kind === 'claimed');
    const ids = claimed.attempts.map(({ attemptId }) => attemptId);
    assert.ok(ids.includes(free) && !ids.includes(held));
  },
);

test.todo(
  'USG-315 the program of one release and of its neighbour change money on one database at once, and the totals equal the records',
);
test.todo(
  'USG-316 24 payers make 1,250 changes of money a second with 1 ms added to every message (measured by `pnpm dev:load:money`, not by a test)',
);
