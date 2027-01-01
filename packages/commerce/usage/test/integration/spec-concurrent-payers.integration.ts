// People who spend at the same time do not wait for each other (USG-301 to USG-316). A case of what is
// accepted and not built is an expected failure. `forPayer` switches that lock off: what it runs is serialized by the
// payers' rows alone. Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { afterAll, beforeAll, test } from 'vitest';
import { sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { setFreeze } from '../fixtures/administration.js';
import {
  authorizeAttempt,
  bindExecution,
  claimReconciliations,
  closeOperation,
  correctAttempt,
  financeTransaction,
  recordEffect,
  releaseAttempt,
  reserveAttempt,
  services,
  settleAttempt,
  withoutTheOneLock,
} from '../fixtures/funded.js';
import type { NamedPayer } from '../fixtures/funded.js';
import {
  forPayer,
  hold,
  holdingRows,
  meetHalfway,
  meetHeld,
  waits,
} from '../fixtures/held-lock.js';
import type { Change, Run } from '../fixtures/held-lock.js';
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
import type { Result, Route } from '../fixtures/provisional.js';
import { must } from '../fixtures/must.js';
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

/** Every change with every change after it. */
const PAIRS = Object.keys(CHANGES).flatMap((first) =>
  Object.keys(CHANGES).map((next) => ({ first, next })),
);

function makeChange(name: string, payer: string) {
  const make = CHANGES[name];
  assert.ok(make);
  return make(payer);
}

/** `next` runs while `first` is held uncommitted, with the one lock switched off. */
async function meetAlone(
  pair: (typeof PAIRS)[number],
  first: Awaited<ReturnType<typeof fundedAccount>>,
  next: Awaited<ReturnType<typeof fundedAccount>>,
) {
  const held: Change<{ kind: string }> = await makeChange(
    pair.first,
    first.accountId,
  );
  const change = await makeChange(pair.next, next.accountId);
  return await meetHeld(
    t,
    held,
    () => forPayer({ userId: next.userId })(t.db, change),
    forPayer({ userId: first.userId }),
  );
}

/** Both changes are under way at once, with the one lock switched off. */
async function assertNoDeadlock(
  pair: (typeof PAIRS)[number],
  first: Awaited<ReturnType<typeof fundedAccount>>,
  next: Awaited<ReturnType<typeof fundedAccount>>,
) {
  const one = await makeChange(pair.first, first.accountId);
  const two = await makeChange(pair.next, next.accountId);
  const results = await meetHalfway(
    t,
    () => forPayer({ userId: first.userId })(t.db, one),
    () => forPayer({ userId: next.userId })(t.db, two),
  );
  assert.ok(results.every(({ kind }) => kind !== 'refused'));
  await assertReconciled(t.admin);
}

test('USG-301 a change of a payer waits for that payer’s locked row', async () => {
  const { userId, accountId } = await fundedAccount(t);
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
      const call = financeTransaction(t.db, settling(attemptId), { userId });
      return [await waits(t, call), call] as const;
    },
  );
  assert.equal(waited, true);
  assert.equal((await settled).kind, 'committed');
});

test('USG-302 two transactions that name the same two payers in opposite order both wait for the first and then commit', async () => {
  const [one, two] = [await fundedAccount(t), await fundedAccount(t)];
  const operations = [
    await openBoundTo(t.db, one.accountId, [alloc(ROUTE_A, 100n)]),
    await openBoundTo(t.db, two.accountId, [alloc(ROUTE_A, 100n)]),
  ];
  const [low, high] = [one.accountId, two.accountId].sort();
  const lockRow = `
    SELECT
      1
    FROM
      usage_account
    WHERE
      id = $1
    FOR NO KEY UPDATE
  `;
  const both = await holdingRows(t, lockRow, [low], async () => {
    const calls = [operations, operations.toReversed()].map((ids) =>
      forPayer({ listOperations: () => Promise.resolve(ids) })(t.db, () =>
        Promise.resolve('ran'),
      ),
    );
    await t.waitUntilBlocked(2);
    // Neither holds the second row while it waits for the first.
    await holdingRows(t, `${lockRow} NOWAIT`, [high], () => Promise.resolve());
    return calls;
  });
  assert.deepEqual(await Promise.all(both), ['ran', 'ran']);
});

test('USG-304 a payer that appears among the named operations after the locks is held before the body runs again', async () => {
  const [one, late] = [await fundedAccount(t), await fundedAccount(t)];
  const subjectId = `subject-${one.accountId}`;
  const opensFor = (accountId: string) => {
    const openOperation = operation(entries.composition, 'openOperation');
    const input = opening(accountId, [alloc(ROUTE_A, 100n)], { subjectId });
    return ((tx, fin) => openOperation(tx, fin, input)) satisfies Change;
  };
  await run(t.db, opensFor(one.accountId));
  const listOperations = async (tx: Tx) => {
    const { rows: found } = await tx.execute<{ readonly id: string }>(sql`
      SELECT
        id
      FROM
        usage_operation
      WHERE
        subject_id = ${subjectId}
        AND closed_at IS NULL
    `);
    return found.map(({ id }) => id);
  };
  let begun = 0;

  const closed = await forPayer({ listOperations })(t.db, async (tx, fin) => {
    begun += 1;
    if (begun === 1) {
      await forPayer({ userId: late.userId })(t.db, opensFor(late.accountId));
    }
    const ids = await listOperations(tx);
    for (const operationId of ids) {
      await closeOperation(tx, fin, {
        operationId,
        execution: null,
        outcome: 'failed',
      });
    }
    return ids.length;
  });

  assert.deepEqual({ begun, closed }, { begun: 2, closed: 2 });
  assert.deepEqual(await t.db.transaction((tx) => listOperations(tx)), []);
});

test.each(Object.keys(CHANGES))(
  'USG-305 without the one lock, %s does not wait for a settlement of another payer',
  async (next) => {
    const { waited } = await meetAlone(
      { first: 'settle', next },
      await fundedAccount(t),
      await fundedAccount(t),
    );
    assert.equal(waited, false);
  },
);

test('USG-305 USG-308 without the one lock, an authorization does not wait for an authorization of another payer', async () => {
  const { waited } = await meetAlone(
    { first: 'authorize', next: 'authorize' },
    await fundedAccount(t),
    await fundedAccount(t),
  );
  assert.equal(waited, false);
});

test.each(PAIRS)(
  'USG-306 without the one lock, $first and $next of one payer end without a deadlock, and the totals equal the records',
  async (pair) => {
    const payer = await fundedAccount(t);
    await assertNoDeadlock(pair, payer, payer);
  },
);

test.each(PAIRS)(
  'USG-306 without the one lock, $first and $next of two payers end without a deadlock, and the totals equal the records',
  async (pair) => {
    await assertNoDeadlock(
      pair,
      await fundedAccount(t),
      await fundedAccount(t),
    );
  },
);

/**
 * Calls on two routes of this case alone that share only the widest total, as text and images do.
 * Their first cost makes the other totals.
 */
async function makeTwoRoutes() {
  const own = randomUUID();
  const makeRoute = (source: string): Route => ({
    source: `${source}-${own}`,
    provider: `${source}-provider-${own}`,
    item: source,
  });
  const [text, image] = [makeRoute('text'), makeRoute('image')];
  const { accountId: earlier } = await fundedAccount(t);
  await spend(t.db, earlier, ROUTE_A, 10n);
  /** A payer of its own with a call in flight on each route. */
  const prepare = async (names: readonly ('text' | 'image')[]) => {
    const routes = names.map((name) => (name === 'text' ? text : image));
    const { userId, accountId } = await fundedAccount(t);
    // Its window counts the calls of both routes.
    const window = { window: 'elapsed', durationMinutes: 60 };
    await setScoped(t.owner, { accountId, amountMicrousd: 50_000n, ...window });
    const operationId = await openBoundTo(
      t.db,
      accountId,
      routes.map((route) => alloc(route, 100n)),
    );
    const calls: string[] = [];
    for (const route of routes) {
      calls.push(await authorizeRoute(t.db, operationId, route, 100n));
    }
    return { finance: forPayer({ userId }), calls };
  };
  return { prepare };
}

/** Settles the calls one after another in one transaction. */
function settlingAll(calls: readonly string[]): Change {
  return async (tx, fin) => {
    for (const attemptId of calls) {
      await settling(attemptId)(tx, fin);
    }
  };
}

/** Who begins first, and the routes whose calls each settles in one transaction, as a failed picture does. */
const ROUTE_ORDERS = [
  { first: ['text', 'image'], next: ['image'] },
  { first: ['image'], next: ['text', 'image'] },
  { first: ['text', 'image'], next: ['image', 'text'] },
] as const;

test.each(ROUTE_ORDERS)(
  'USG-305 USG-321 without the one lock, a payer that settles $next does not wait for another’s transaction that has settled $first and not ended',
  async ({ first, next }) => {
    const { prepare } = await makeTwoRoutes();
    const one = await prepare(first);
    const two = await prepare(next);

    const { waited } = await meetHeld(
      t,
      settlingAll(one.calls),
      () => two.finance(t.db, settlingAll(two.calls)),
      one.finance,
    );

    assert.equal(waited, false);
    await assertReconciled(t.admin);
  },
);

test.each(ROUTE_ORDERS)(
  'USG-306 USG-321 without the one lock, payers that settle $first and $next and meet at the totals end without a deadlock, and the totals equal the records',
  async ({ first, next }) => {
    const { prepare } = await makeTwoRoutes();
    const one = await prepare(first);
    const two = await prepare(next);

    // Both have made the totals that were missing and wait for the one that they share.
    const both = await holdingRows(
      t,
      `
        SELECT
          1
        FROM
          usage_meter
        WHERE
          mode = 'scripted'
          AND account_id IS NULL
          AND source IS NULL
          AND provider IS NULL
        FOR NO KEY UPDATE
      `,
      [],
      async () => {
        const settled = one.finance(t.db, settlingAll(one.calls));
        await t.waitUntilBlocked(1);
        const other = two.finance(t.db, settlingAll(two.calls));
        await t.waitUntilBlocked(2);
        return [settled, other];
      },
    );

    await Promise.all(both);
    await assertReconciled(t.admin);
  },
);

/** Settles the call with the plans that `settings` leave to the database. */
function settlingBy(settings: readonly string[], attemptId: string): Change {
  return async (tx, fin) => {
    for (const name of settings) {
      await tx.execute(sql`
        SELECT
          set_config(${name}, 'off', TRUE)
      `);
    }
    await settling(attemptId)(tx, fin);
  };
}

test('USG-306 USG-321 without the one lock, two payers whose plans find the shared totals in opposite orders end without a deadlock', async () => {
  await ownDatabase(async (own) => {
    const [one, two] = [await fundedAccount(own), await fundedAccount(own)];
    await spend(own.db, one.accountId, ROUTE_A, 10n);
    const [first, next] = [
      await inFlight(one.accountId, own.db),
      await inFlight(two.accountId, own.db),
    ];
    const shared = await rows<{ id: string }>(
      own.admin,
      `
        SELECT
          id::text AS id
        FROM
          usage_meter
        WHERE
          account_id IS NULL
        ORDER BY
          scope_key DESC
      `,
    );
    // A scan of the table now finds the totals in the opposite order of the index.
    for (const { id } of shared) {
      await own.admin.query(
        `
          UPDATE usage_meter
          SET
            settled_microusd = settled_microusd
          WHERE
            id = $1
        `,
        [id],
      );
    }

    const holding = <T>(
      held: readonly ({ id: string } | undefined)[],
      body: () => Promise<T>,
    ) =>
      holdingRows(
        own,
        `
          SELECT
            1
          FROM
            usage_meter
          WHERE
            id = ANY ($1)
          FOR NO KEY UPDATE
        `,
        [held.map((row) => must(row, 'a shared total').id)],
        body,
      );
    // Both wait for the first total that they write, then go on until the middle one stops them.
    const both = await holding([shared[2]], async () => {
      const started = await holding([shared[0], shared[4]], async () => {
        const settled = forPayer({ userId: one.userId })(
          own.db,
          settlingBy(['enable_seqscan'], first),
        );
        const other = forPayer({ userId: two.userId })(
          own.db,
          settlingBy(
            ['enable_indexscan', 'enable_bitmapscan', 'enable_mergejoin'],
            next,
          ),
        );
        await own.waitUntilBlocked(2);
        return [settled, other];
      });
      await own.waitUntilBlocked(2);
      return started;
    });

    await Promise.all(both);
    await assertReconciled(own.admin);
  });
});

/** Runs the changes of `payer` as the applications do, under the one lock. */
function underTheOneLock(payer: NamedPayer): Run {
  return async (db, change) => {
    const result = await services.finance.financeTransaction(db, payer, change);
    assert(result.kind === 'committed');
    return result.value;
  };
}

test.fails(
  'USG-305 a settlement does not wait for a settlement of another payer',
  async () => {
    const [one, two] = [await fundedAccount(t), await fundedAccount(t)];
    const first = settling(await inFlight(one.accountId));
    const next = settling(await inFlight(two.accountId));
    const { waited } = await meetHeld(
      t,
      first,
      () => underTheOneLock({ userId: two.userId })(t.db, next),
      underTheOneLock({ userId: one.userId }),
    );
    assert.equal(waited, false);
  },
);

test('USG-320 the transaction by payers alone does not wait for the one lock', async () => {
  const { userId, accountId } = await fundedAccount(t);
  const attemptId = await inFlight(accountId);
  const { waited } = await meetHeld(
    t,
    () => Promise.resolve(),
    () => forPayer({ userId })(t.db, settling(attemptId)),
    underTheOneLock('nobody'),
  );
  assert.equal(waited, false);
});

test('USG-307 a body that has settled a call opens no operation, and nothing of it is written', async () => {
  const { accountId } = await fundedAccount(t);
  const attemptId = await inFlight(accountId);
  await assert.rejects(
    financeTransaction(t.db, async (tx, fin) => {
      await settling(attemptId)(tx, fin);
      await opens(accountId)(tx, fin);
    }),
    /opens an operation after it moved a total/,
  );
  const [attempt] = await rows<{ state: string }>(
    t.admin,
    `
      SELECT
        state
      FROM
        usage_attempt
      WHERE
        id = $1
    `,
    [attemptId],
  );
  assert.equal(attempt?.state, 'authorized');
});

function freezing(accountId: string | null) {
  return ((tx, fin) =>
    setFreeze(tx, fin, {
      changeId: randomUUID(),
      accountId,
      frozen: true,
      expectedVersion: null,
      operatorId: 'operator',
      reason: 'test',
    })) satisfies Change;
}

test.each(['platform', 'account'] as const)(
  'USG-308 USG-198 without the one lock, a freeze of the %s waits for the authorization under way, and one begun while it waits is refused',
  async (frozen) => {
    await ownDatabase(async (own) => {
      const [first, second] = [
        await fundedAccount(own),
        await fundedAccount(own),
      ];
      const granted = await reservedCall(first.accountId, own.db);
      const late = await reservedCall(second.accountId, own.db);
      const commit = await hold(
        own.db,
        authorizing(granted),
        forPayer({ userId: first.userId }),
      );
      const freeze = forPayer('nobody')(
        own.owner,
        freezing(frozen === 'account' ? second.accountId : null),
      );
      let refused: Promise<unknown>;
      try {
        await own.waitUntilBlocked(1);
        refused = forPayer({ userId: second.userId })(
          own.db,
          authorizing(late),
        );
        await own.waitUntilBlocked(2);
      } finally {
        await commit();
      }
      assert.equal((await freeze).kind, 'set');
      assert.deepEqual(await refused, { kind: 'refused', code: 'frozen' });
    });
  },
);

/** Runs every change as an operator's, with the one lock switched off. */
function byOperator(own: TestDatabase): Run {
  return (_db, change) => forPayer('nobody')(own.owner, change);
}

function settingPlatformLimit(
  item: string,
  expectedVersion: number | null = null,
): Change<Result> {
  const input = limitInput({
    accountId: null,
    amountMicrousd: 1000n,
    scope: { ...ROUTE_A, item },
    expectedVersion,
  });
  const setLimit = operation(entries.administration, 'setLimit');
  return (tx, fin) => setLimit(tx, fin, input);
}

test('USG-309 without the one lock, a change of a platform limit does not wait for a payer’s transaction', async () => {
  await ownDatabase(async (own) => {
    const { userId, accountId } = await fundedAccount(own);
    const attemptId = await reservedCall(accountId, own.db);
    const { waited } = await meetHeld(
      own,
      authorizing(attemptId),
      () => byOperator(own)(own.db, settingPlatformLimit('model')),
      forPayer({ userId }),
    );
    assert.equal(waited, false);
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

test('USG-67 USG-88 USG-309 without the one lock, platform limits set at once stop at 32, and one change sent twice at once is recorded once', async () => {
  await ownDatabase(async (own) => {
    await fundedAccount(own);
    const operator = byOperator(own);
    const meet = (first: Change<Result>, next: Change<Result>) =>
      meetHeld(own, first, () => operator(own.db, next), operator);
    // With the lifetime and the day limit of the funding, 31 are active.
    for (let n = 0; n < 29; n += 1) {
      await operator(own.db, settingPlatformLimit(`model-${String(n)}`));
    }
    const beyond = await meet(
      settingPlatformLimit('model-29'),
      settingPlatformLimit('model-30'),
    );
    assert.deepEqual(beyond, {
      waited: true,
      result: { kind: 'refused', code: 'limit_bound' },
    });
    const change = settingPlatformLimit('model-0', 1);
    const twice = await meet(change, change);
    assert.deepEqual(twice, {
      waited: true,
      result: { kind: 'existing', version: 2 },
    });
  });
});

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

/** Which of two calls of two payers, each with an identity to name, holds it. */
async function assertIdentities(
  attemptIds: readonly string[],
  expected: readonly (string | null)[],
) {
  const held = await rows<{ id: string; effect_id: string | null }>(
    t.admin,
    `
      SELECT
        id::text AS id,
        effect_id
      FROM
        usage_attempt
      WHERE
        id = ANY ($1)
    `,
    [attemptIds],
  );
  const byId = new Map(held.map((row) => [row.id, row.effect_id]));
  assert.deepEqual(
    attemptIds.map((id) => byId.get(id)),
    expected,
  );
}

async function makeTwoCalls() {
  const [one, two] = [await fundedAccount(t), await fundedAccount(t)];
  const first = await inFlight(one.accountId);
  const second = await inFlight(two.accountId);
  return {
    first,
    second,
    effectId: `gen-${first}`,
    ofOne: forPayer({ userId: one.userId }),
    ofTwo: forPayer({ userId: two.userId }),
  };
}

function recording(attemptId: string, effectId: string) {
  return ((tx, fin) =>
    recordEffect(tx, fin, { attemptId, effectId })) satisfies Change;
}

const CLAIMED = { kind: 'settled', warnings: ['effect_claimed'] };

test.each([
  {
    held: 'settles',
    records: settling,
    next: 'settles',
    names: settling,
    answer: CLAIMED,
  },
  {
    held: 'settles',
    records: settling,
    next: 'records',
    names: recording,
    answer: { kind: 'claimed' },
  },
  {
    held: 'records',
    records: recording,
    next: 'settles',
    names: settling,
    answer: CLAIMED,
  },
  {
    held: 'records',
    records: recording,
    next: 'records',
    names: recording,
    answer: { kind: 'claimed' },
  },
] as const)(
  'USG-312 without the one lock, a transaction that $next an identity does not wait for another’s that $held it and has not ended',
  async ({ records, names, answer }) => {
    const { first, second, effectId, ofOne, ofTwo } = await makeTwoCalls();
    const other: Change = names(second, effectId);

    const { waited, result } = await meetHeld(
      t,
      records(first, effectId),
      () => ofTwo(t.db, other),
      ofOne,
    );

    assert.equal(waited, false);
    assert.deepEqual(result, answer);
    await assertIdentities([first, second], [effectId, null]);
    await assertReconciled(t.admin);
  },
);

test('USG-312 without the one lock, an attempt that holds its identity keeps it while another’s transaction names it', async () => {
  const { first, second, effectId, ofOne, ofTwo } = await makeTwoCalls();
  await ofOne(t.db, recording(first, effectId));

  const { waited, result } = await meetHeld(
    t,
    settling(second, effectId),
    () => ofOne(t.db, settling(first, effectId)),
    ofTwo,
  );

  assert.equal(waited, false);
  assert.deepEqual(result, { kind: 'settled', warnings: [] });
  await assertIdentities([first, second], [effectId, null]);
});

/** Runs a change for the payer and rolls its transaction back once the change is done. */
function rollingBack(payer: Run): Run {
  return async <T>(db: Db, change: Change<T>): Promise<T> => {
    const done: T[] = [];
    await assert.rejects(
      payer(db, async (tx, fin) => {
        done.push(await change(tx, fin));
        throw new Error('rolled back');
      }),
      /rolled back/,
    );
    return must(done[0], 'the change that was rolled back');
  };
}

test('USG-312 without the one lock, a settlement keeps its booked cost and its warning when the transaction that held the identity is rolled back', async () => {
  const { first, second, effectId, ofOne, ofTwo } = await makeTwoCalls();

  const { waited, result } = await meetHeld(
    t,
    settling(second, effectId),
    () => ofOne(t.db, settling(first, effectId)),
    rollingBack(ofTwo),
  );

  assert.equal(waited, false);
  assert.deepEqual(result, CLAIMED);
  await assertIdentities([first, second], [null, null]);
  const [booked] = await rows<{ state: string; cost: string }>(
    t.admin,
    `
      SELECT
        state,
        cost_microusd::text AS cost
      FROM
        usage_attempt
      WHERE
        id = $1
    `,
    [first],
  );
  assert.deepEqual(booked, { state: 'settled', cost: '10' });
  await assertReconciled(t.admin);
});

test('USG-312 USG-167 without the one lock, an estimated attempt without an identity ignores a report that names one another transaction is recording', async () => {
  const { first, second, effectId, ofOne, ofTwo } = await makeTwoCalls();
  await ofOne(t.db, settling(first, null, 'estimated'));

  const { waited, result } = await meetHeld(
    t,
    settling(second, effectId),
    () => ofOne(t.db, settling(first, effectId)),
    rollingBack(ofTwo),
  );

  assert.equal(waited, false);
  assert.deepEqual(result, { kind: 'settled', warnings: ['report_ignored'] });
  await assertIdentities([first, second], [null, null]);
  const [kept] = await rows<{ basis: string }>(
    t.admin,
    `
      SELECT
        cost_basis AS basis
      FROM
        usage_attempt
      WHERE
        id = $1
    `,
    [first],
  );
  assert.equal(kept?.basis, 'estimated');
});

/** A change of one account's limit, of the scope of `item`, or of its allowance. */
function settingAccountLimit(
  accountId: string,
  item: string | null,
  expectedVersion: number | null = null,
  amountMicrousd = 1000n,
): Change<Result> {
  const input = limitInput({
    accountId,
    amountMicrousd,
    expectedVersion,
    ...(item === null ? {} : { scope: { ...ROUTE_A, item } }),
  });
  const setLimit = operation(entries.administration, 'setLimit');
  return (tx, fin) => setLimit(tx, fin, input);
}

test.each([
  { next: 'another change of that account’s limits', of: 'same', waits: true },
  { next: 'a change of another account’s limit', of: 'other', waits: false },
  { next: 'a change of a platform limit', of: 'platform', waits: false },
] as const)(
  'USG-322 without the one lock, whether $next waits for a change of an account’s limit: $waits',
  async ({ of, waits: expected }) => {
    await ownDatabase(async (own) => {
      const [one, two] = [await fundedAccount(own), await fundedAccount(own)];
      const operator = byOperator(own);
      const next = {
        same: settingAccountLimit(one.accountId, 'second'),
        other: settingAccountLimit(two.accountId, 'second'),
        platform: settingPlatformLimit('second'),
      }[of];

      const { waited } = await meetHeld(
        own,
        settingAccountLimit(one.accountId, 'first'),
        () => operator(own.db, next),
        operator,
      );

      assert.equal(waited, expected);
    });
  },
);

test('USG-322 without the one lock, a change of an account’s limit does not wait for that account’s payer', async () => {
  await ownDatabase(async (own) => {
    const { userId, accountId } = await fundedAccount(own);
    const attemptId = await reservedCall(accountId, own.db);

    const { waited } = await meetHeld(
      own,
      authorizing(attemptId),
      () => byOperator(own)(own.db, settingAccountLimit(accountId, 'model')),
      forPayer({ userId }),
    );

    assert.equal(waited, false);
  });
});

test.fails(
  'USG-322 a change of an account’s limit does not wait for a payer’s transaction',
  async () => {
    await ownDatabase(async (own) => {
      const { accountId } = await fundedAccount(own);
      const attemptId = await inFlight(accountId, own.db);
      const { waited } = await meetHeld(own, settling(attemptId), () =>
        run(own.owner, settingAccountLimit(accountId, 'model')),
      );
      assert.equal(waited, false);
    });
  },
);

test('USG-67 USG-88 USG-322 without the one lock, limits of one account set at once stop at 32, and one change sent twice at once is recorded once', async () => {
  await ownDatabase(async (own) => {
    const { accountId } = await fundedAccount(own);
    const operator = byOperator(own);
    const meet = (first: Change<Result>, next: Change<Result>) =>
      meetHeld(own, first, () => operator(own.db, next), operator);
    const setting = (n: number, version: number | null = null) =>
      settingAccountLimit(accountId, `model-${String(n)}`, version);
    // With the allowance of the funding, 31 are active.
    for (let n = 0; n < 30; n += 1) {
      await operator(own.db, setting(n));
    }

    const beyond = await meet(setting(30), setting(31));
    assert.deepEqual(beyond, {
      waited: true,
      result: { kind: 'refused', code: 'limit_bound' },
    });

    const change = setting(0, 1);
    const twice = await meet(change, change);
    assert.deepEqual(twice, {
      waited: true,
      result: { kind: 'existing', version: 2 },
    });
  });
});

test('USG-322 USG-89 without the one lock, one change identity sent at once for two accounts fails once and is then a conflict', async () => {
  await ownDatabase(async (own) => {
    const [one, two] = [await fundedAccount(own), await fundedAccount(own)];
    const changeId = randomUUID();
    const setLimit = operation(entries.administration, 'setLimit');
    const setting = (accountId: string): Change<Result> => {
      const input = limitInput({
        accountId,
        amountMicrousd: 1000n,
        scope: ROUTE_A,
        changeId,
      });
      return (tx, fin) => setLimit(tx, fin, input);
    };
    const send = () =>
      withoutTheOneLock.financeTransaction(
        own.owner,
        'nobody',
        setting(two.accountId),
      );

    const { result } = await meetHeld(
      own,
      setting(one.accountId),
      send,
      byOperator(own),
    );

    assert.partialDeepStrictEqual(result, {
      kind: 'refused',
      code: 'transaction_failed',
    });
    assert.deepEqual(await send(), {
      kind: 'committed',
      value: { kind: 'conflict' },
    });
  });
});

test('USG-323 without the one lock, an opening does not wait for a lowering of the allowance under way, and the next one is decided by it', async () => {
  await ownDatabase(async (own) => {
    const { userId, accountId } = await fundedAccount(own);
    await spend(own.db, accountId, ROUTE_A, 10n);
    const payer = forPayer({ userId });

    const { waited, result } = await meetHeld(
      own,
      settingAccountLimit(accountId, null, 1, 5n),
      () => payer(own.db, opens(accountId)),
      byOperator(own),
    );

    assert.equal(waited, false);
    assert.equal(result.kind, 'opened');
    assert.deepEqual(await payer(own.db, opens(accountId)), {
      kind: 'refused',
      code: 'account_limit_exceeded',
    });
  });
});

// Sits out the limit of 1 s itself.
test('USG-313 a settlement that waits too long for the platform’s totals is refused busy with nothing written, and the same settlement is booked afterwards', async () => {
  const { accountId } = await fundedAccount(t);
  await spend(t.db, accountId, ROUTE_A, 10n);
  const attemptId = await inFlight(accountId);
  const [answer, ended] = await holdingRows(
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
      // Three times the bound: a wait without one is still waiting then.
      const giveUp = pause(3000, 'still waiting', { ref: false });
      return [await Promise.race([call, giveUp]), call] as const;
    },
  );
  await ended;
  assert.deepEqual(answer, {
    kind: 'refused',
    code: 'busy',
    lock: 'totals',
  });
  await assertReconciled(t.admin);

  const settled = await run(t.db, settling(attemptId));

  assert.equal(settled.kind, 'settled');
  await assertReconciled(t.admin);
});

test('USG-314 a claim passes over an attempt that another transaction holds', async () => {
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
});

test.todo(
  'USG-315 the program of one release and of its neighbour change money on one database at once, and the totals equal the records',
);
test.todo(
  'USG-316 24 payers make 1,250 changes of money a second with 1 ms added to every message (measured by `pnpm dev:load:money`, not by a test)',
);
