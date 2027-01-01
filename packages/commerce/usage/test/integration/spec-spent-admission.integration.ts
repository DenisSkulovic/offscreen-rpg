// Spending goes on until a limit is used up (USG-287 to USG-300). What neighbouring releases
// do to each other (USG-300) is in spec-release-neighbours. Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import {
  listUsageAccounts,
  readAccountSpending,
  setLimit,
} from '../fixtures/administration.js';
import { freeze } from '../fixtures/freeze.js';
import {
  authorizeAttempt,
  closeOperation,
  settleAttempt,
} from '../fixtures/funded.js';
import {
  ROUTE_A,
  alloc,
  count,
  entries,
  open,
  openBoundTo,
  opening,
  operation,
  operationIdOf,
  reserveRoute,
} from '../fixtures/provisional.js';
import { expire } from '../fixtures/seeded-rows.js';
import { meterOf } from '../fixtures/stored-money.js';
import { authorized, fundedAccount, run, usageOf } from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});

const STEP = { purpose: 'story-step' } as const;
const TOO_MANY = { kind: 'refused', code: 'too_many_open' } as const;

/** An open step of the account with a cap of `cap`, bound to `exec-1`. */
async function step(
  accountId: string,
  cap: bigint,
  db = t.db,
): Promise<string> {
  return await openBoundTo(db, accountId, [alloc(ROUTE_A, cap)], STEP);
}

function openStep(accountId: string, cap: bigint, db = t.db) {
  return open(db, opening(accountId, [alloc(ROUTE_A, cap)], STEP));
}

async function settle(
  attemptId: string,
  costUsd: string,
  db = t.db,
): Promise<void> {
  await run(db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: { costUsd, effectId: null, basis: 'estimated' },
    }),
  );
}

/** Spends `costUsd` of the account through one delivered step. */
async function spent(
  accountId: string,
  cap: bigint,
  costUsd: string,
  db = t.db,
): Promise<void> {
  const operationId = await step(accountId, cap, db);
  await settle(await authorized(db, operationId, cap), costUsd, db);
  await close(operationId, db);
}

async function close(operationId: string, db = t.db): Promise<void> {
  await run(db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );
}

async function operationsOf(accountId: string): Promise<number> {
  return await count(t.admin, 'FROM usage_operation WHERE account_id = $1', [
    accountId,
  ]);
}

function outcomes(
  results: readonly { kind: string; code?: unknown }[],
): string[] {
  return results
    .map(({ kind, code }) => (kind === 'refused' ? String(code) : kind))
    .sort();
}

const threeOfTen = [
  ...Array<string>(3).fill('opened'),
  ...Array<string>(7).fill('too_many_open'),
].sort();

test('USG-287 a fourth open operation of one mode and purpose is refused as too_many_open and writes nothing', async () => {
  const { accountId } = await fundedAccount(t);
  for (let n = 0; n < 3; n += 1) {
    await step(accountId, 100n);
  }
  assert.deepEqual(await openStep(accountId, 100n), TOO_MANY);
  assert.equal(await operationsOf(accountId), 3);
});

test('USG-287 USG-289 of ten openings at once for one account three open and seven are refused', async () => {
  const { accountId } = await fundedAccount(t);
  const results = await Promise.all(
    Array.from({ length: 10 }, () => openStep(accountId, 100n)),
  );
  assert.deepEqual(outcomes(results), threeOfTen);
});

test('USG-288 a call in flight keeps the place of its operation, also after the deadline and after the closing, and its settlement frees it', async () => {
  const { accountId } = await fundedAccount(t);
  // A holder that died before it sent anything: its place is free at the deadline.
  await expire(t.admin, await step(accountId, 100n));
  const calls: string[] = [];
  for (const end of ['expired', 'closed', 'expired'] as const) {
    const operationId = await step(accountId, 100n);
    calls.push(await authorized(t.db, operationId, 100n));
    await (end === 'closed'
      ? close(operationId)
      : expire(t.admin, operationId));
  }
  assert.deepEqual(await openStep(accountId, 100n), TOO_MANY);
  const [first] = calls;
  assert.ok(first !== undefined);
  await settle(first, '0.0001');
  assert.equal((await openStep(accountId, 100n)).kind, 'opened');
});

test('USG-288 a call that nobody settles gives its place back one hour after the deadline', async () => {
  const { accountId } = await fundedAccount(t);
  const operations: string[] = [];
  for (let n = 0; n < 3; n += 1) {
    const operationId = await step(accountId, 100n);
    await authorized(t.db, operationId, 100n);
    await expire(t.admin, operationId, '59 minutes');
    operations.push(operationId);
  }
  assert.deepEqual(await openStep(accountId, 100n), TOO_MANY);
  const [first] = operations;
  assert.ok(first !== undefined);
  await expire(t.admin, first, '61 minutes');
  assert.equal((await openStep(accountId, 100n)).kind, 'opened');
});

test('USG-287 a freeze is answered before a limit that is used up, and that before the count of three', async () => {
  const { accountId } = await fundedAccount(t, { account: 1000n });
  const running = await step(accountId, 100n);
  await step(accountId, 100n);
  await step(accountId, 100n);
  assert.deepEqual(await openStep(accountId, 100n), TOO_MANY);
  await settle(await authorized(t.db, running, 100n), '0.001');
  assert.deepEqual(await openStep(accountId, 100n), {
    kind: 'refused',
    code: 'account_limit_exceeded',
  });
  await freeze(t, accountId);
  assert.deepEqual(await openStep(accountId, 100n), {
    kind: 'refused',
    code: 'frozen',
  });
});

test('USG-290 at three, a repeated key and another purpose are still answered, and only a fourth of this one is refused', async () => {
  const { accountId } = await fundedAccount(t);
  const first = opening(accountId, [alloc(ROUTE_A, 100n)], STEP);
  const operationId = operationIdOf(await open(t.db, first));
  await step(accountId, 100n);
  await step(accountId, 100n);
  assert.deepEqual(await open(t.db, first), {
    kind: 'existing',
    operationId,
  });
  const picture = opening(accountId, [alloc(ROUTE_A, 100n)], {
    purpose: 'story-illustration',
  });
  assert.equal((await open(t.db, picture)).kind, 'opened');
  assert.deepEqual(await openStep(accountId, 100n), TOO_MANY);
});

test('USG-290 three open steps of one mode leave the other mode free', async () => {
  const { accountId } = await fundedAccount(t);
  await run(t.owner, (tx, fin) =>
    setLimit(tx, fin, {
      changeId: randomUUID(),
      mode: 'live',
      accountId,
      window: 'lifetime',
      amountMicrousd: 1000n,
      expectedVersion: null,
      operatorId: 'operator',
      reason: 'test',
    }),
  );
  for (let n = 0; n < 3; n += 1) {
    await step(accountId, 100n);
  }
  const live = opening(accountId, [alloc(ROUTE_A, 100n)], {
    ...STEP,
    mode: 'live',
  });
  assert.equal((await open(t.db, live)).kind, 'opened');
});

test('USG-288 a call is refused once the deadline has passed, also in a transaction that began before it', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await step(accountId, 100n);
  const { attemptId } = await reserveRoute(t.db, operationId, ROUTE_A, 1n);
  assert.ok(typeof attemptId === 'string');
  await expire(t.admin, operationId, '-300 milliseconds');
  const late = await run(t.db, async (tx, fin) => {
    await tx.execute(sql`
      SELECT
        pg_sleep(0.5)
    `);
    return await authorizeAttempt(tx, fin, { attemptId, execution: 'exec-1' });
  });
  assert.deepEqual(late, { kind: 'refused', code: 'operation_expired' });
});

test('USG-291 an opening is admitted while less than the limit is spent, whatever it asks, and refused once it is used up', async () => {
  const { accountId } = await fundedAccount(t, { account: 1000n });
  await spent(accountId, 500n, '0.0009');
  const operationId = await step(accountId, 5000n);
  await settle(await authorized(t.db, operationId, 500n), '0.0001');
  assert.deepEqual(await openStep(accountId, 1n), {
    kind: 'refused',
    code: 'account_limit_exceeded',
  });
});

test('USG-291 a ceiling of the platform follows the same rule, under its own code', async () => {
  const own = await createTestDatabase();
  try {
    const { accountId } = await fundedAccount(own, {
      platformLifetime: 100n,
    });
    const operationId = await step(accountId, 500n, own.db);
    await settle(await authorized(own.db, operationId, 500n), '0.0001', own.db);
    assert.deepEqual(await openStep(accountId, 1n, own.db), {
      kind: 'refused',
      code: 'platform_limit_exceeded',
    });
  } finally {
    await own.close();
  }
});

test('USG-292 what runs is not spent, and an estimate is from the moment it is booked', async () => {
  const { accountId } = await fundedAccount(t, { account: 1000n });
  const running = await step(accountId, 1000n);
  await step(accountId, 1000n);
  await settle(await authorized(t.db, running, 1000n), '0.001');
  assert.deepEqual(await openStep(accountId, 1n), {
    kind: 'refused',
    code: 'account_limit_exceeded',
  });
});

test('USG-293 ten openings at once just below a limit leave what is spent under the limit and three caps', async () => {
  const { accountId } = await fundedAccount(t, { account: 1000n });
  await spent(accountId, 500n, '0.000999');
  const results = await Promise.all(
    Array.from({ length: 10 }, () => openStep(accountId, 500n)),
  );
  assert.deepEqual(outcomes(results), threeOfTen);
  for (const result of results) {
    if (result.kind === 'opened') {
      const operationId = operationIdOf(result);
      await run(t.db, (tx, fin) =>
        operation(entries.composition, 'bindExecution')(tx, fin, {
          operationId,
          execution: 'exec-1',
        }),
      );
      await settle(await authorized(t.db, operationId, 500n), '0.0005');
    }
  }
  const meter = await meterOf(t.admin, accountId, {});
  assert.equal(meter?.settled, '2499');
});

test('USG-292 USG-293 a step that spends the rest and ends lets no other in, however they meet', async () => {
  const { accountId } = await fundedAccount(t, { account: 1000n });
  await spent(accountId, 500n, '0.000999');
  const running = await step(accountId, 500n);
  await step(accountId, 500n);
  await step(accountId, 500n);
  const attempt = await authorized(t.db, running, 500n);

  const [, ...results] = await Promise.all([
    settle(attempt, '0.0005').then(() => close(running)),
    ...Array.from({ length: 10 }, () => openStep(accountId, 500n)),
  ]);

  const refusals = ['account_limit_exceeded', 'too_many_open'];
  for (const outcome of outcomes(results)) {
    assert.ok(refusals.includes(outcome), outcome);
  }
});

test('USG-293 under a ceiling of the platform, each of several accounts opens at most three', async () => {
  const own = await createTestDatabase();
  try {
    const funding = { platformLifetime: 1000n };
    const accounts = [
      await fundedAccount(own, funding),
      await fundedAccount(own, funding),
      await fundedAccount(own, funding),
    ];
    const results = await Promise.all(
      accounts.flatMap(({ accountId }) =>
        Array.from({ length: 4 }, () => openStep(accountId, 500n, own.db)),
      ),
    );
    assert.deepEqual(
      outcomes(results),
      [
        ...Array<string>(9).fill('opened'),
        ...Array<string>(3).fill('too_many_open'),
      ].sort(),
    );
  } finally {
    await own.close();
  }
});

test('USG-294 checkOpening answers as an opening would, from the routes and the purpose alone', async () => {
  const { accountId, userId } = await fundedAccount(t);
  const checkOpening = operation(entries.composition, 'checkOpening');
  const asked = {
    userId,
    mode: 'scripted',
    routes: [ROUTE_A],
    purpose: STEP.purpose,
  };
  assert.deepEqual(await checkOpening(t.db, asked), { kind: 'ok' });
  for (let n = 0; n < 3; n += 1) {
    await step(accountId, 100n);
  }
  assert.deepEqual(await checkOpening(t.db, asked), TOO_MANY);
});

test('USG-295 USG-216 a limit is read with what it has spent and what remains, and no held amount', async () => {
  const { accountId } = await fundedAccount(t);
  await spent(accountId, 100n, '0.00004');
  await step(accountId, 100n);
  const { limits } = await usageOf(t, accountId, 'scripted');
  const own = limits.filter((limit) => limit.accountId === accountId);
  assert.ok(own.length > 0);
  for (const limit of own) {
    assert.equal(limit.settledMicrousd, 40n);
    assert.equal(limit.remainingMicrousd, limit.limitMicrousd - 40n);
  }
  for (const limit of limits) {
    assert.ok(!('heldMicrousd' in limit) && !('countedMicrousd' in limit));
  }
});

test('USG-296 a page of spending gives the settled money of each scope alone', async () => {
  const { accountId, userId } = await fundedAccount(t);
  await spent(accountId, 100n, '0.0001');
  const page = await readAccountSpending(t.db, {
    userId,
    mode: 'scripted',
    after: null,
    limit: 100,
  });
  assert.ok(page.kind === 'page');
  assert.ok(page.scopes.length > 0);
  assert.ok(page.scopes.every((scope) => !('heldMicrousd' in scope)));
});

test('USG-297 an operation that runs adds nothing to what was spent today', async () => {
  const own = await createTestDatabase();
  try {
    const { accountId, userId } = await fundedAccount(own, { mode: 'live' });
    await openBoundTo(own.db, accountId, [alloc(ROUTE_A, 500n)], {
      mode: 'live',
    });
    const listed = await listUsageAccounts(own.db, {
      after: null,
      limit: 100,
    });
    assert.equal(
      listed.find((account) => account.userId === userId)?.spentTodayMicrousd,
      0n,
    );
  } finally {
    await own.close();
  }
});

/** Every total of Usage: the meters, their days and the elapsed windows. */
async function totals(): Promise<unknown[]> {
  const read = await Promise.all(
    [
      'SELECT id, settled_microusd::text FROM usage_meter ORDER BY id',
      'SELECT meter_id, day::text, settled_microusd::text FROM usage_meter_day ORDER BY meter_id, day',
      'SELECT limit_id, starts_at::text, settled_microusd::text FROM usage_limit_window ORDER BY limit_id, starts_at',
    ].map((text) => t.admin.query(text)),
  );
  return read.map(({ rows }) => rows as unknown[]);
}

test('USG-299 an opening, a reservation, a release and a closing change no total', async () => {
  const { accountId } = await fundedAccount(t);
  const before = await totals();

  const operationId = await step(accountId, 100n);
  assert.deepEqual(await totals(), before, 'opening');
  const { attemptId } = await reserveRoute(t.db, operationId, ROUTE_A, 40n);
  assert.deepEqual(await totals(), before, 'reservation');
  assert.ok(typeof attemptId === 'string');
  await run(t.db, (tx, fin) =>
    operation(entries.composition, 'releaseAttempt')(tx, fin, {
      attemptId,
      execution: 'exec-1',
    }),
  );
  assert.deepEqual(await totals(), before, 'release');
  await reserveRoute(t.db, operationId, ROUTE_A, 40n);
  await close(operationId);
  assert.deepEqual(await totals(), before, 'closing');
});
