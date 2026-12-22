// Reconciling estimates over the real database (USG-73, USG-74): the due order and its claims, the
// totals a correction moves, and its race with repeated reports. The decisions are unit tests.
// Needs USAGE_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import {
  listUsageAccounts,
  readAccountUsage,
} from '../../src/account-administration.js';
import {
  claimReconciliations,
  closeOperation,
  correctAttempt,
  postponeReconciliation,
  settleAttempt,
} from '../../src/composition/index.js';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';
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
before(async () => {
  t = await createTestDatabase();
});
after(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

const estimate = (attemptId: string, effectId: string) =>
  run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: {
        costUsd: '0.0002',
        effectId,
        basis: 'estimated',
      },
    }),
  );
const correct = (attemptId: string, costUsd: string) =>
  run(t.db, (tx, fin) => correctAttempt(tx, fin, { attemptId, costUsd }));
const entriesOf = (attemptId: string) =>
  rows(
    t.admin,
    `select seq, cost_usd::text as cost, delta_microusd::text as delta, basis, effect_id as "effectId"
     from usage_settlement where attempt_id = $1 order by seq`,
    [attemptId],
  );

test('USG-73 two claims at once share the due reads, the longest due first, and never return one twice', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, {
    cap: 2_000n,
    maxAttempts: 6,
  });
  const due: string[] = [];
  // Settled in the opposite of the order they fall due in; the last is not due yet.
  for (const minutes of [10, 20, 30, 40, -10]) {
    const attemptId = await authorized(t.db, operationId, 200n);
    await estimate(attemptId, randomUUID());
    await t.admin.query(
      'update usage_attempt set reconcile_after = now() - make_interval(mins => $2) where id = $1',
      [attemptId, minutes],
    );
    if (minutes > 0) {
      due.unshift(attemptId);
    }
  }
  const claim = async (limit: number) => {
    const claimed = await run(t.db, (tx, fin) =>
      claimReconciliations(tx, fin, {
        provider: 'openrouter',
        limit,
        claimSeconds: 60,
      }),
    );
    assert.ok(claimed.status === 'claimed');
    return claimed.attempts.map((a) => a.attemptId);
  };
  const both = await Promise.all([claim(2), claim(2)]);
  assert.deepEqual(
    both.sort(([a = ''], [b = '']) => due.indexOf(a) - due.indexOf(b)),
    [due.slice(0, 2), due.slice(2)],
  );
  assert.deepEqual(await claim(100), []);
  const [held] = await rows<{ seconds: number }>(
    t.admin,
    'select extract(epoch from reconcile_after - now())::int as seconds from usage_attempt where id = $1',
    [due[0]],
  );
  assert.ok(held && held.seconds > 50 && held.seconds <= 60);
});

test('USG-36 USG-71 only the account’s estimates whose record is still to be read are provisional', async () => {
  const { userId, accountId } = await fundedAccount(t);
  const other = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, {
    cap: 2_000n,
    maxAttempts: 6,
  });
  const provisional = async (): Promise<unknown> => {
    const read = await readAccountUsage(t.db, { userId, mode: 'scripted' });
    assert.ok(read.status === 'account');
    const listed = (
      await listUsageAccounts(t.db, { after: null, limit: 100 })
    ).find((row) => row.userId === userId);
    assert.equal(
      listed?.modes.scripted.provisionalMicrousd,
      read.provisionalMicrousd,
    );
    assert.equal(listed.modes.live.provisionalMicrousd, 0n);
    return read.provisionalMicrousd;
  };
  const estimated = async (operation: string, effectId: string | null) => {
    const attemptId = await authorized(t.db, operation, 300n);
    await run(t.db, (tx, fin) =>
      settleAttempt(tx, fin, {
        attemptId,
        outcome: { costUsd: '0.0002', effectId, basis: 'estimated' },
      }),
    );
    return attemptId;
  };
  assert.equal(await provisional(), 0n);
  const corrected = await estimated(operationId, randomUUID());
  const ended = await estimated(operationId, randomUUID());
  // It names no charge, so no record is ever read: this estimate stands.
  await estimated(operationId, null);
  // Another account's estimate, and a reported cost, are not counted.
  await estimated(await openBound(t.db, other.accountId), randomUUID());
  const reported = await authorized(t.db, operationId, 300n);
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId: reported,
      outcome: { costUsd: '0.0001', effectId: randomUUID() },
    }),
  );
  assert.equal(await provisional(), 400n);
  await correct(corrected, '0.00015');
  assert.equal(await provisional(), 200n);
  await run(t.db, (tx, fin) =>
    postponeReconciliation(tx, fin, { attemptId: ended, otherIdentity: true }),
  );
  assert.equal(await provisional(), 0n);
});

test('USG-74 USG-38 USG-64 a correction of an old, closed operation moves the day and window it was counted in, up and down', async () => {
  const { accountId } = await fundedAccount(t);
  const limit = await setScoped(t.owner, {
    accountId,
    window: 'elapsed',
    durationMinutes: 60,
    amountMicrousd: 10_000n,
  });
  assert.equal(limit.status, 'set');
  const old = new Date('2026-06-14T10:00:00Z');
  const operationId = await openBoundTo(
    t.db,
    accountId,
    [alloc(ROUTE_A, 1_000n)],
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
      `select settled_microusd::int as n, held_microusd::int as held from usage_meter
       where account_id = $1 and source is null and provider is null`,
      [accountId],
    ),
    days: await rows(
      t.admin,
      `select d.day::text, d.settled_microusd::int as n from usage_meter_day d join usage_meter m on m.id = d.meter_id
       where m.account_id = $1 and m.source is null and m.provider is null order by d.day`,
      [accountId],
    ),
    windows: await rows(
      t.admin,
      `select w.settled_microusd::int as n from usage_limit_window w join usage_limit l on l.id = w.limit_id
       where l.account_id = $1 order by w.starts_at`,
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
  assert.equal((await correct(up, '0.0005')).status, 'corrected');
  assert.deepEqual(await totals(), expected(700));
  await assertReconciled(t.admin);
  assert.equal((await correct(down, '0.00005')).status, 'corrected');
  assert.deepEqual(await totals(), expected(550));
});

test('USG-40 USG-74 the ledger numbers a charge and its correction, and refuses a number twice', async () => {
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
      `insert into usage_settlement (id, attempt_id, cost_usd, basis, seq, delta_microusd, reporter)
       values ($1, $2, 0, 'reported', 2, 0, 'runtime')`,
      [randomUUID(), attemptId],
    ),
    /usage_settlement_seq_unique/,
  );
});

test('USG-74 USG-43 corrections racing each other and a repeated settlement book the reported cost once', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const attemptId = await authorized(t.db, operationId, 200n);
  const effectId = randomUUID();
  await estimate(attemptId, effectId);
  const [settled, ...corrected] = await Promise.all([
    estimate(attemptId, effectId),
    ...Array.from({ length: 4 }, () => correct(attemptId, '0.0003')),
  ]);
  assert.deepEqual(settled, { status: 'settled', warnings: [] });
  assert.deepEqual(corrected.map((c) => c.status).sort(), [
    'corrected',
    ...Array<string>(3).fill('existing'),
  ]);
  assert.equal((await entriesOf(attemptId)).length, 2);
  const [stored] = await rows(
    t.admin,
    'select cost_microusd::int as cost, cost_basis, reconcile_after from usage_attempt where id = $1',
    [attemptId],
  );
  assert.deepEqual(stored, {
    cost: 300,
    cost_basis: 'reported',
    reconcile_after: null,
  });
});

test('USG-75 the time a postponed read answers is the time the attempt keeps', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const attemptId = await authorized(t.db, operationId, 200n);
  await estimate(attemptId, randomUUID());
  await t.admin.query(
    "update usage_attempt set ended_at = now() - interval '1 hour' where id = $1",
    [attemptId],
  );
  const postponed = await run(t.db, (tx, fin) =>
    postponeReconciliation(tx, fin, { attemptId }),
  );
  assert.ok(postponed.status === 'postponed', postponed.status);
  const [stored] = await rows<{ after: Date; minutes: number }>(
    t.admin,
    `select reconcile_after as after, round(extract(epoch from reconcile_after - ended_at) / 60)::int as minutes
     from usage_attempt where id = $1`,
    [attemptId],
  );
  assert.deepEqual(stored, {
    after: new Date(postponed.readAfter),
    minutes: 120,
  });
});
