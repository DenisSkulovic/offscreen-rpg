// Reconciling estimates over the real database (USG-73, USG-74): the due order and its claims, the
// totals a correction moves, and its race with repeated reports. The decisions are unit tests.
// Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import {
  listUsageAccounts,
  readAccountUsage,
} from '../fixtures/administration.js';
import {
  claimReconciliations,
  closeOperation,
  correctAttempt,
  settleAttempt,
} from '../fixtures/funded.js';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import {
  ROUTE_A,
  alloc,
  authorizeRoute,
  openBoundTo,
  rows,
  setScoped,
  spend,
} from '../fixtures/provisional.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import {
  authorized,
  fundedAccount,
  openBound,
  run,
} from '../fixtures/usage.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

async function estimate(
  attemptId: string,
  effectId: string | null,
): ReturnType<typeof settleAttempt> {
  return await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: { costUsd: '0.0002', effectId, basis: 'estimated' },
    }),
  );
}

async function correct(
  attemptId: string,
  costUsd: string,
): ReturnType<typeof correctAttempt> {
  return await run(t.db, (tx, fin) =>
    correctAttempt(tx, fin, { attemptId, costUsd }),
  );
}

/** Claims the reads due for a minute, and returns their attempts. */
async function claim(limit: number): Promise<string[]> {
  const claimed = await run(t.db, (tx, fin) =>
    claimReconciliations(tx, fin, {
      provider: 'openrouter',
      limit,
      claimSeconds: 60,
    }),
  );
  assert.ok(claimed.kind === 'claimed');
  return claimed.attempts.map((a) => a.attemptId);
}

/** Moves an attempt's next read to `seconds` ago, as only time can. */
async function makeDue(attemptId: string, seconds: number): Promise<void> {
  await t.admin.query(
    `
      UPDATE usage_attempt
      SET
        reconcile_after = now() - make_interval(secs => $2)
      WHERE
        id = $1
    `,
    [attemptId, seconds],
  );
}

async function entriesOf(attemptId: string): Promise<object[]> {
  return await rows(
    t.admin,
    `
      SELECT
        seq,
        cost_usd::text AS cost,
        delta_microusd::text AS delta,
        basis,
        effect_id AS "effectId"
      FROM
        usage_settlement
      WHERE
        attempt_id = $1
      ORDER BY
        seq
    `,
    [attemptId],
  );
}

test('USG-73 USG-173 two claims at once share the due reads, the longest due first, and never return one twice', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, {
    cap: 2000n,
    maxAttempts: 6,
  });
  const due: string[] = [];
  // Settled in the opposite of the order they fall due in; the last is not due yet.
  for (const minutes of [10, 20, 30, 40, -10]) {
    const attemptId = await authorized(t.db, operationId, 200n);
    await estimate(attemptId, randomUUID());
    await makeDue(attemptId, minutes * 60);
    if (minutes > 0) {
      due.unshift(attemptId);
    }
  }
  const both = await Promise.all([claim(2), claim(2)]);
  assert.deepEqual(
    both.sort(([a = ''], [b = '']) => due.indexOf(a) - due.indexOf(b)),
    [due.slice(0, 2), due.slice(2)],
  );
  assert.deepEqual(await claim(100), []);
  const [held] = await rows<{ seconds: number }>(
    t.admin,
    `
      SELECT
        extract(
          epoch
          FROM
            reconcile_after - now()
        )::int AS seconds
      FROM
        usage_attempt
      WHERE
        id = $1
    `,
    [due[0]],
  );
  assert.ok(held && held.seconds > 50 && held.seconds <= 60);
});

test('USG-173 a claim whose caller stopped is due again once its time has passed', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const attemptId = await authorized(t.db, operationId, 200n);
  await estimate(attemptId, randomUUID());
  await makeDue(attemptId, 1);
  assert.ok((await claim(100)).includes(attemptId));

  // The minute of the claim passes, and its caller never reported.
  await t.admin.query(
    `
      UPDATE usage_attempt
      SET
        reconcile_after = reconcile_after - interval '60 seconds'
      WHERE
        id = $1
    `,
    [attemptId],
  );

  assert.ok((await claim(100)).includes(attemptId));
  assert.ok(!(await claim(100)).includes(attemptId));
});

test('USG-219 USG-226 only the account’s estimates of the mode whose record is still to be read are provisional', async () => {
  const { userId, accountId } = await fundedAccount(t);
  // Only for the platform's limits in the other mode.
  await fundedAccount(t, { mode: 'live' });
  const estimated = async (operationId: string, effectId: string | null) => {
    const attemptId = await authorized(t.db, operationId, 300n);
    await estimate(attemptId, effectId);
    return attemptId;
  };
  const cap = { cap: 2000n, maxAttempts: 6 };
  const operationId = await openBound(t.db, accountId, cap);
  await estimated(operationId, randomUUID());
  await correct(await estimated(operationId, randomUUID()), '0.00015');
  // It names no charge, so no record is ever read: this estimate stands.
  await estimated(operationId, null);
  const other = await fundedAccount(t);
  const elsewhere = await openBound(t.db, other.accountId, cap);
  await estimated(elsewhere, randomUUID());
  const amountMicrousd = 1000n;
  await setScoped(t.owner, { accountId, mode: 'live', amountMicrousd });
  const live = await openBound(t.db, accountId, { mode: 'live' });
  await estimated(live, randomUUID());
  await estimated(live, randomUUID());

  const listed = (
    await listUsageAccounts(t.db, { after: null, limit: 100 })
  ).find((row) => row.userId === userId);
  for (const [mode, provisional] of [
    ['scripted', 200n],
    ['live', 400n],
  ] as const) {
    const read = await readAccountUsage(t.db, { userId, mode });
    assert.ok(read.kind === 'account');
    assert.equal(read.provisionalMicrousd, provisional, mode);
    assert.equal(listed?.modes[mode].provisionalMicrousd, provisional, mode);
  }
});

test('USG-178 USG-179 USG-180 a correction of an old, closed operation moves the day and window it was counted in, up and down', async () => {
  const { accountId } = await fundedAccount(t);
  const limit = await setScoped(t.owner, {
    accountId,
    window: 'elapsed',
    durationMinutes: 60,
    amountMicrousd: 10_000n,
  });
  assert.equal(limit.kind, 'set');
  const old = new Date('2026-06-14T10:00:00Z');
  const operationId = await openBoundTo(
    t.db,
    accountId,
    [alloc(ROUTE_A, 1000n)],
    {},
    old,
  );
  const up = await authorizeRoute(t.db, operationId, ROUTE_A, 200n);
  const down = await authorizeRoute(t.db, operationId, ROUTE_A, 200n);
  await estimate(up, randomUUID());
  await estimate(down, randomUUID());
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'failed',
    }),
  );
  // Another day and another window have begun since.
  await spend(t.db, accountId, ROUTE_A, 70n, new Date('2026-06-16T10:00:00Z'));
  /** The account's total, and its days and windows, oldest first. */
  const totals = async () => ({
    all: await rows(
      t.admin,
      `
        SELECT
          settled_microusd::int AS n,
          held_microusd::int AS held
        FROM
          usage_meter
        WHERE
          account_id = $1
          AND source IS NULL
          AND provider IS NULL
      `,
      [accountId],
    ),
    days: await rows(
      t.admin,
      `
        SELECT
          meter_day.day::text,
          meter_day.settled_microusd::int AS n
        FROM
          usage_meter_day AS meter_day
          INNER JOIN usage_meter AS meter ON meter.id = meter_day.meter_id
        WHERE
          meter.account_id = $1
          AND meter.source IS NULL
          AND meter.provider IS NULL
        ORDER BY
          meter_day.day
      `,
      [accountId],
    ),
    windows: await rows(
      t.admin,
      `
        SELECT
          limit_window.settled_microusd::int AS n
        FROM
          usage_limit_window AS limit_window
          INNER JOIN usage_limit AS spending_limit ON spending_limit.id = limit_window.limit_id
        WHERE
          spending_limit.account_id = $1
        ORDER BY
          limit_window.starts_at
      `,
      [accountId],
    ),
  });
  const expected = (n: number) => ({
    all: [{ n: n + 70, held: 0 }],
    days: [
      { day: '2026-06-14', n },
      { day: '2026-06-16', n: 70 },
    ],
    windows: [{ n }, { n: 70 }],
  });
  assert.deepEqual(await totals(), expected(400));
  assert.equal((await correct(up, '0.0005')).kind, 'corrected');
  assert.deepEqual(await totals(), expected(700));
  await assertReconciled(t.admin);
  assert.equal((await correct(down, '0.00005')).kind, 'corrected');
  assert.deepEqual(await totals(), expected(550));
});

test('USG-176 USG-249 USG-250 the ledger numbers a charge and its correction, and refuses a number twice', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const attemptId = await authorized(t.db, operationId, 200n);
  const effectId = randomUUID();
  await estimate(attemptId, effectId);
  await correct(attemptId, '0.00015');
  assert.deepEqual(await entriesOf(attemptId), [
    { seq: 1, cost: '0.0002', delta: '200', basis: 'estimated', effectId },
    { seq: 2, cost: '0.00015', delta: '-50', basis: 'reported', effectId },
  ]);
  await assert.rejects(
    t.admin.query(
      `
        INSERT INTO
          usage_settlement (
            id,
            attempt_id,
            cost_usd,
            basis,
            seq,
            delta_microusd,
            reporter
          )
        VALUES
          ($1, $2, 0, 'reported', 2, 0, 'runtime')
      `,
      [randomUUID(), attemptId],
    ),
    /usage_settlement_seq_unique/,
  );
});

test('USG-74 USG-163 USG-183 corrections racing each other and a repeated settlement book the reported cost once', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const attemptId = await authorized(t.db, operationId, 200n);
  const effectId = randomUUID();
  await estimate(attemptId, effectId);
  const [settled, ...corrected] = await Promise.all([
    estimate(attemptId, effectId),
    ...Array.from({ length: 4 }, () => correct(attemptId, '0.0003')),
  ]);
  assert.deepEqual(settled, { kind: 'settled', warnings: [] });
  assert.deepEqual(corrected.map((c) => c.kind).sort(), [
    'corrected',
    ...Array<string>(3).fill('existing'),
  ]);
  assert.equal((await entriesOf(attemptId)).length, 2);
  const [stored] = await rows(
    t.admin,
    `
      SELECT
        cost_microusd::int AS cost,
        cost_basis,
        reconcile_after
      FROM
        usage_attempt
      WHERE
        id = $1
    `,
    [attemptId],
  );
  assert.deepEqual(stored, {
    cost: 300,
    cost_basis: 'reported',
    reconcile_after: null,
  });
});

/** Every total of the platform and of each account, in a stable order. */
async function meterTotals(): Promise<object[]> {
  return await rows(
    t.admin,
    `
      SELECT
        account_id,
        mode,
        source,
        provider,
        item,
        settled_microusd::text AS settled,
        held_microusd::text AS held
      FROM
        usage_meter
      ORDER BY
        id
    `,
    [],
  );
}

/** A call of a new account, estimated at 200 micro-USD, whose record is due. */
async function dueEstimate(): Promise<string> {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const attemptId = await authorized(t.db, operationId, 200n);
  await estimate(attemptId, randomUUID());
  await makeDue(attemptId, 1);
  return attemptId;
}

test('USG-279 a correction that would fill the platform’s total is refused, the estimate stands and another account still books', async () => {
  const attemptId = await dueEstimate();
  const before = await meterTotals();

  // All but the largest amount a total holds, in whole dollars.
  assert.deepEqual(await correct(attemptId, '9223372036854'), {
    kind: 'refused',
    code: 'invalid_input',
  });

  assert.deepEqual(await meterTotals(), before);
  assert.deepEqual(
    (await entriesOf(attemptId)).map((entry) => ({ ...entry, effectId: '' })),
    [
      {
        seq: 1,
        cost: '0.0002',
        delta: '200',
        basis: 'estimated',
        effectId: '',
      },
    ],
  );
  // Still an estimate with a read due, so it is put off and ended as any unread one (USG-75).
  assert.ok((await claim(100)).includes(attemptId));
  // An account that comes after it still opens, reserves and settles.
  const other = await dueEstimate();
  assert.equal((await correct(other, '0.0003')).kind, 'corrected');
});

// Keep it last: it leaves the shared platform total far above its limit, so no later case could open.
test('USG-279 USG-181 a correction below the bound, far above the estimate, is booked in full', async () => {
  const attemptId = await dueEstimate();

  assert.deepEqual(await correct(attemptId, '999999999.999999'), {
    kind: 'corrected',
    costMicrousd: 999_999_999_999_999n,
    deltaMicrousd: 999_999_999_999_799n,
  });
});
