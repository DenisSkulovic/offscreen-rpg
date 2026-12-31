// Reading accounts on the real database: the list of accounts, its pages, and that what a read shows
// is one state of the database (USG-36, USG-71, USG-213).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, test, vi } from 'vitest';
import {
  createAccount,
  listUsageAccounts,
} from '../fixtures/administration.js';
import {
  closeOperation,
  correctAttempt,
  settleAttempt,
} from '../fixtures/funded.js';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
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
  fundedAccount,
  openBound,
  run,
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

type Position = NonNullable<Parameters<typeof listUsageAccounts>[1]['after']>;

/** How many queries `read` sends on the connections it takes from `db`. */
async function queriesOf(db: TestDatabase['db'], read: () => Promise<unknown>) {
  const spies: { mock: { calls: unknown[] } }[] = [];
  const watch = (client: { query: (...args: never[]) => unknown }) => {
    spies.push(vi.spyOn(client, 'query'));
  };
  db.$client.on('acquire', watch);
  try {
    await read();
    return spies.reduce((total, { mock }) => total + mock.calls.length, 0);
  } finally {
    db.$client.off('acquire', watch);
    vi.restoreAllMocks();
  }
}

/** An account with one call settled at an estimate of 200. */
async function estimatedAccount() {
  const { userId, accountId } = await fundedAccount(t);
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
  return { userId, accountId, attemptId };
}

/** Starts a read that has its totals and waits for the attempts while their estimate is corrected to 50. */
async function readDuringCorrection<T>(
  attemptId: string,
  read: () => Promise<T>,
): Promise<T> {
  const { reading } = await run(t.owner, async (tx, fin) => {
    // Holds the read between the totals it counted and the attempts it reads next.
    await tx.execute(sql`LOCK TABLE usage_attempt IN ACCESS EXCLUSIVE MODE`);
    const reading = read();
    await t.waitUntilBlocked();
    const corrected = await correctAttempt(tx, fin, {
      attemptId,
      costUsd: '0.00005',
    });
    assert.equal(corrected.kind, 'corrected');
    return { reading };
  });
  return await reading;
}

test('USG-71 accounts that spent nothing today are listed by user identifier, a page at a time', async () => {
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
      const last = listed.at(-1);
      const after =
        last === undefined ? null : { spentTodayMicrousd: 0n, userId: last };
      page = await listUsageAccounts(own.db, { after, limit: 2 });
      listed.push(...page.map((row) => row.userId));
    } while (page.length === 2);
    const stored = await own.admin.query<{ user_id: string }>(`
      SELECT
        user_id
      FROM
        usage_account
      ORDER BY
        user_id
    `);
    assert.deepEqual(
      listed,
      stored.rows.map((row) => row.user_id),
    );
    assert.equal(listed.length, names.length);
  } finally {
    await own.close();
  }
});

test('USG-225 USG-226 an account is listed with its freeze, its allowance and all it spent, never a narrower limit or scope', async () => {
  const { userId, accountId } = await fundedAccount(t, { account: 5000n });
  // In the other mode it has narrower limits only, and an allowance that was retired.
  const live = { accountId, mode: 'live', amountMicrousd: 4000n } as const;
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
        allowanceMicrousd: 5000n,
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

test('USG-280 a page of 100 accounts is read with as many queries as a page of one', async () => {
  const own = await createTestDatabase();
  try {
    for (let number = 0; number < 100; number += 1) {
      await run(own.db, (tx, fin) =>
        createAccount(tx, fin, `user-${String(number)}`),
      );
    }
    const count = async (limit: number) =>
      await queriesOf(own.db, async () => {
        const page = await listUsageAccounts(own.db, { after: null, limit });
        assert.equal(page.length, limit);
      });

    const one = await count(1);
    assert.ok(one > 1, `the queries were not seen: ${String(one)}`);
    assert.equal(await count(100), one);
  } finally {
    await own.close();
  }
});

test('USG-225 each account of a page shows its own latest freeze change, never the platform’s or another’s', async () => {
  const own = await createTestDatabase();
  try {
    // The changes of each account in order, true for a freeze.
    const changes = {
      'a-frozen': [true],
      'b-unfrozen': [true, false],
      'c-never': [],
      'd-frozen-again': [true, false, true],
    };
    for (const [userId, history] of Object.entries(changes)) {
      const created = await run(own.db, (tx, fin) =>
        createAccount(tx, fin, userId),
      );
      assert.equal(created.kind, 'account', userId);
      for (const frozen of history) {
        await freeze(own, created.accountId, frozen);
      }
    }
    await freeze(own, null);

    const listed = await listUsageAccounts(own.db, { after: null, limit: 100 });

    assert.deepEqual(
      listed.map(({ userId, frozen }) => [userId, frozen]),
      [
        ['a-frozen', true],
        ['b-unfrozen', false],
        ['c-never', false],
        ['d-frozen-again', true],
      ],
    );
  } finally {
    await own.close();
  }
});

test('USG-227 a page of accounts shorter than its limit is the last', async () => {
  const own = await createTestDatabase();
  try {
    for (const name of ['a', 'b', 'c']) {
      await run(own.db, (tx, fin) => createAccount(tx, fin, name));
    }

    const page = async (userId: string | null) =>
      (
        await listUsageAccounts(own.db, {
          after: userId === null ? null : { spentTodayMicrousd: 0n, userId },
          limit: 2,
        })
      ).map((row) => row.userId);

    assert.deepEqual(await page(null), ['a', 'b']);
    assert.deepEqual(await page('b'), ['c']);
    assert.deepEqual(await page('c'), []);
  } finally {
    await own.close();
  }
});

test('USG-36 USG-213 an account’s limits and its estimates are read as of one moment, though a correction commits between', async () => {
  const { accountId, attemptId } = await estimatedAccount();
  const read = async () => {
    const { limits, provisionalMicrousd } = await usageOf(
      t,
      accountId,
      'scripted',
    );
    const own = must(limits.find((l) => l.accountId === accountId));
    return [own.settledMicrousd, provisionalMicrousd];
  };

  const during = await readDuringCorrection(attemptId, read);

  assert.deepEqual(during, [200n, 200n]);
  assert.deepEqual(await read(), [50n, 0n]);
});

test('USG-213 a page of accounts shows what was spent and its estimates as of one moment, though a correction commits between', async () => {
  const { userId, attemptId } = await estimatedAccount();
  const read = async () => {
    const page = await listUsageAccounts(t.db, { after: null, limit: 100 });
    const { scripted } = must(page.find((row) => row.userId === userId)).modes;
    return [scripted.spentMicrousd, scripted.provisionalMicrousd];
  };

  const during = await readDuringCorrection(attemptId, read);

  assert.deepEqual(during, [200n, 200n]);
  assert.deepEqual(await read(), [50n, 0n]);
});

/** Moves the operation to the day before the current UTC day, as if it was admitted then. */
async function admittedYesterday(db: TestDatabase, operationId: string) {
  await db.admin.query(
    `
      UPDATE usage_operation
      SET
        opened_at = date_trunc('day', now(), 'UTC') - interval '1 second'
      WHERE
        id = $1
    `,
    [operationId],
  );
}

/** An account in `live` mode with an operation holding `cap` and, if given, a call settled in it. */
async function spender(
  db: TestDatabase,
  {
    cap,
    costUsd,
    mode = 'live',
  }: {
    readonly cap: bigint;
    readonly costUsd?: string;
    readonly mode?: 'live' | 'scripted';
  },
) {
  const account = await fundedAccount(db, { mode });
  const operationId = await openBound(db.db, account.accountId, { mode, cap });
  if (costUsd !== undefined) {
    const attemptId = await authorized(db.db, operationId, cap);
    await run(db.db, (tx, fin) =>
      settleAttempt(tx, fin, {
        attemptId,
        outcome: {
          costUsd,
          effectId: `e-${randomUUID()}`,
          basis: 'estimated',
        },
      }),
    );
  }
  return { ...account, operationId };
}

async function close(db: TestDatabase, operationId: string) {
  await run(db.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );
}

/** Every account with what it spent today, in the order of the list. */
async function listedToday(db: TestDatabase) {
  const listed = await listUsageAccounts(db.db, { after: null, limit: 100 });
  return listed.map(({ userId, spentTodayMicrousd }) => [
    userId,
    spentTodayMicrousd,
  ]);
}

test('USG-71 USG-225 USG-297 the accounts are listed by what each spent today in live mode, the most first, held money not among it', async () => {
  const own = await createTestDatabase();
  try {
    // Settled today, and closed, so nothing is held.
    const settled = await spender(own, { cap: 900n, costUsd: '0.0003' });
    await close(own, settled.operationId);
    // Held by an operation admitted yesterday that is still open.
    const held = await spender(own, { cap: 500n });
    await admittedYesterday(own, held.operationId);
    // Held by a call of yesterday that its closed operation still waits for.
    const waiting = await spender(own, { cap: 200n });
    await authorized(own.db, waiting.operationId, 200n);
    await close(own, waiting.operationId);
    await admittedYesterday(own, waiting.operationId);
    // Settled yesterday: nothing of today.
    const yesterday = await spender(own, { cap: 800n, costUsd: '0.0008' });
    await close(own, yesterday.operationId);
    await admittedYesterday(own, yesterday.operationId);
    // Admitted today and still open, a part of its cap settled: that part counts.
    const running = await spender(own, { cap: 1000n, costUsd: '0.0004' });
    // Scripted play spends no real money, settled or held.
    const scripted = await spender(own, {
      cap: 900n,
      costUsd: '0.0004',
      mode: 'scripted',
    });

    const nothing = [
      held.userId,
      waiting.userId,
      yesterday.userId,
      scripted.userId,
    ].sort();

    assert.deepEqual(await listedToday(own), [
      [running.userId, 400n],
      [settled.userId, 300n],
      ...nothing.map((userId) => [userId, 0n]),
    ]);
  } finally {
    await own.close();
  }
});

test('USG-297 a late correction goes to the day its operation was admitted on', async () => {
  const own = await createTestDatabase();
  try {
    const { userId, operationId } = await spender(own, {
      cap: 900n,
      costUsd: '0.0003',
    });
    await close(own, operationId);
    const { rows } = await own.admin.query<{ id: string }>(
      `
        SELECT
          id
        FROM
          usage_attempt
      `,
    );
    await run(own.db, (tx, fin) =>
      correctAttempt(tx, fin, {
        attemptId: must(rows[0]).id,
        costUsd: '0.0007',
      }),
    );
    assert.deepEqual(await listedToday(own), [[userId, 700n]]);

    await admittedYesterday(own, operationId);
    assert.deepEqual(await listedToday(own), [[userId, 0n]]);
  } finally {
    await own.close();
  }
});

test('USG-71 USG-283 a further page is read in the order of then: an unchanged account is on exactly one page, a changed one is found from the first page again', async () => {
  const own = await createTestDatabase();
  try {
    const first = await spender(own, { cap: 500n, costUsd: '0.0005' });
    const second = await spender(own, { cap: 400n, costUsd: '0.0004' });
    const third = await spender(own, { cap: 300n, costUsd: '0.0003' });
    const last = await spender(own, { cap: 100n, costUsd: '0.0001' });
    const page = async (after: Position | null) =>
      await listUsageAccounts(own.db, { after, limit: 2 });
    const before = await page(null);
    const end = must(before.at(-1));
    // The last of all now spends the most.
    const more = await openBound(own.db, last.accountId, {
      mode: 'live',
      cap: 900n,
    });
    const attemptId = await authorized(own.db, more, 900n);
    await run(own.db, (tx, fin) =>
      settleAttempt(tx, fin, {
        attemptId,
        outcome: {
          costUsd: '0.0009',
          effectId: `e-${randomUUID()}`,
          basis: 'estimated',
        },
      }),
    );

    const further = await page({
      spentTodayMicrousd: end.spentTodayMicrousd,
      userId: end.userId,
    });

    assert.deepEqual(
      [...before, ...further].map(({ userId }) => userId),
      [first.userId, second.userId, third.userId],
    );
    assert.equal((await page(null))[0]?.userId, last.userId);
  } finally {
    await own.close();
  }
});
