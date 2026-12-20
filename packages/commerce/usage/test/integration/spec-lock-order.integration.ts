// The lock-order case of USG-63 and USG-64 in real time: an opening that began before another
// committed, and waited for the finance lock, is admitted no earlier than that commit, joins the
// elapsed window the other opened, and its settlement lands in that window.
// Needs USAGE_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';
import { must } from '../fixtures/must.js';
import {
  ROUTE_A,
  alloc,
  entries,
  operation,
  authorizeRoute,
  open,
  openBoundTo,
  opening,
  operationIdOf,
  rows,
  setScoped,
  settleCost,
  usd,
} from '../fixtures/provisional.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { fundedAccount, run, show } from '../fixtures/usage.js';
import { bindExecution } from '../../src/composition/index.js';

let t: TestDatabase;
before(async () => {
  t = await createTestDatabase();
});
after(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

const openOperation = operation(entries.composition, 'openOperation');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('USG-63 an opening that began first and waited for the lock joins the window the lock holder opened, and settles into it', async () => {
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  assert.equal(
    (
      await setScoped(t.owner, {
        accountId,
        window: 'elapsed',
        durationMinutes: 300,
        amountMicrousd: 10_000n,
      })
    ).status,
    'set',
  );
  let commitA: () => void = () => undefined;
  const holdA = new Promise<void>((resolve) => {
    commitA = resolve;
  });
  // A takes the finance lock, waits so that B begins, opens a window, and keeps the lock until told.
  const a = run(t.db, async (tx, fin) => {
    await sleep(400);
    const opened = await openOperation(
      tx,
      fin,
      opening(accountId, [alloc(ROUTE_A, 100n)]),
    );
    await holdA;
    return opened;
  });
  await sleep(100);
  // B begins now, before A's window exists, and waits for the lock.
  const b = run(t.db, (tx, fin) =>
    openOperation(tx, fin, opening(accountId, [alloc(ROUTE_A, 100n)])),
  );
  await sleep(700);
  commitA();
  const [first, second] = await Promise.all([a, b]);
  const idA = operationIdOf(first);
  const idB = operationIdOf(second);
  const [window] = await rows<{ starts_at: Date; settled: string }>(
    t.admin,
    `select w.starts_at, w.settled_microusd::text as settled from usage_limit_window w
     join usage_limit l on l.id = w.limit_id where l.account_id = $1`,
    [accountId],
  );
  const windows = await rows(
    t.admin,
    `select count(*)::int as n from usage_limit_window w join usage_limit l on l.id = w.limit_id where l.account_id = $1`,
    [accountId],
  );
  assert.deepEqual(
    windows,
    [{ n: 1 }],
    'B joined A window, it did not open another',
  );
  const opened = await rows<{
    id: string;
    opened_at: Date;
    window_start: Date;
  }>(
    t.admin,
    `select o.id, o.opened_at, ow.starts_at as window_start from usage_operation o
     join usage_operation_window ow on ow.operation_id = o.id where o.id in ($1, $2)`,
    [idA, idB],
  );
  const at = (id: string) =>
    must(
      opened.find((o) => o.id === id),
      id,
    );
  const start = must(window).starts_at.getTime();
  assert.equal(at(idA).window_start.getTime(), start);
  assert.equal(at(idB).window_start.getTime(), start, show(opened));
  // A opened the window: it starts at A's stored admission time, and B, which began first and
  // waited, was counted in it. Stored facts, not a comparison of wall-clock readings, which a
  // backward clock step can reorder (PROPOSAL, "Why this is deterministic").
  assert.equal(at(idA).opened_at.getTime(), start, 'A opened the window');
  // B's settlement lands in that window.
  await run(t.db, (tx, fin) =>
    bindExecution(tx, fin, { operationId: idB, execution: 'exec-1' }),
  );
  const attemptId = await authorizeRoute(t.db, idB, ROUTE_A, 100n);
  assert.equal((await settleCost(t.db, attemptId, usd(70n))).status, 'settled');
  const [after] = await rows<{ settled: string }>(
    t.admin,
    `select w.settled_microusd::text as settled from usage_limit_window w
     join usage_limit l on l.id = w.limit_id where l.account_id = $1`,
    [accountId],
  );
  assert.equal(after?.settled, '70');
});

test('USG-63 the admission time of an opening at a chosen instant decides its Vilnius day and window, not the transaction start', async () => {
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  const base = new Date('2026-06-14T20:59:59.999Z');
  const before = await openBoundTo(
    t.db,
    accountId,
    [alloc(ROUTE_A, 10n)],
    {},
    base,
  );
  const after = await openBoundTo(
    t.db,
    accountId,
    [alloc(ROUTE_A, 10n)],
    {},
    new Date('2026-06-14T21:00:00.000Z'),
  );
  const days = await rows<{ id: string; day: string }>(
    t.admin,
    'select id, opened_day::text as day from usage_operation where id in ($1, $2)',
    [before, after],
  );
  assert.equal(days.find((d) => d.id === before)?.day, '2026-06-14');
  assert.equal(days.find((d) => d.id === after)?.day, '2026-06-15');
  assert.equal(
    (await open(t.db, opening(accountId, [alloc(ROUTE_A, 1n)]))).status,
    'opened',
  );
});
