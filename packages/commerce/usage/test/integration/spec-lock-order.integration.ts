// The lock-order case of USG-63 and USG-64 on the database's clock: an opening that began before another
// committed, and waited for the finance lock, is admitted no earlier than that commit, joins the
// elapsed window the other opened, and its settlement lands in that window.
// Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { must } from '../fixtures/must.js';
import {
  ROUTE_A,
  alloc,
  entries,
  operation,
  authorizeRoute,
  opening,
  operationIdOf,
  rows,
  setScoped,
  settleCost,
  usd,
} from '../fixtures/provisional.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { fundedAccount, run, show } from '../fixtures/usage.js';
import { bindExecution, lockPayer } from '../fixtures/funded.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

const openOperation = operation(entries.composition, 'openOperation');

test('USG-63 USG-64 an opening that began first and waited for the lock joins the window the lock holder opened, and settles into it', async () => {
  const { accountId } = await fundedAccount(t, { account: 100_000n });
  assert.equal(
    (
      await setScoped(t.owner, {
        accountId,
        window: 'elapsed',
        durationMinutes: 300,
        amountMicrousd: 10_000n,
      })
    ).kind,
    'set',
  );
  let aHolds: () => void = () => undefined;
  const holding = new Promise<void>((resolve) => {
    aHolds = resolve;
  });
  let allowOpening: () => void = () => undefined;
  const bWaits = new Promise<void>((resolve) => {
    allowOpening = resolve;
  });
  // A takes the finance lock, opens a window only once B has begun and waits, and then commits.
  const a = run(t.db, async (tx, fin) => {
    aHolds();
    await bWaits;
    return await openOperation(
      tx,
      fin,
      opening(accountId, [alloc(ROUTE_A, 100n)]),
    );
  });
  await holding;
  // B begins now, before A's window exists, and waits for the lock.
  const b = run(t.db, (tx, fin) =>
    openOperation(tx, fin, opening(accountId, [alloc(ROUTE_A, 100n)])),
  );
  await t.waitUntilBlocked();
  allowOpening();
  const [first, second] = await Promise.all([a, b]);
  const idA = operationIdOf(first);
  const idB = operationIdOf(second);
  const [window] = await rows<{ starts_at: Date; settled: string }>(
    t.admin,
    `
      SELECT
        limit_window.starts_at,
        limit_window.settled_microusd::text AS settled
      FROM
        usage_limit_window AS limit_window
        INNER JOIN usage_limit AS spending_limit ON spending_limit.id = limit_window.limit_id
      WHERE
        spending_limit.account_id = $1
    `,
    [accountId],
  );
  const windows = await rows(
    t.admin,
    `
      SELECT
        count(*)::int AS n
      FROM
        usage_limit_window AS limit_window
        INNER JOIN usage_limit AS spending_limit ON spending_limit.id = limit_window.limit_id
      WHERE
        spending_limit.account_id = $1
    `,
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
    `
      SELECT
        operation.id,
        operation.opened_at,
        recorded.starts_at AS window_start
      FROM
        usage_operation AS operation
        INNER JOIN usage_operation_window AS recorded ON recorded.operation_id = operation.id
      WHERE
        operation.id IN ($1, $2)
    `,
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
  assert.equal((await settleCost(t.db, attemptId, usd(70n))).kind, 'settled');
  const [after] = await rows<{ settled: string }>(
    t.admin,
    `
      SELECT
        limit_window.settled_microusd::text AS settled
      FROM
        usage_limit_window AS limit_window
        INNER JOIN usage_limit AS spending_limit ON spending_limit.id = limit_window.limit_id
      WHERE
        spending_limit.account_id = $1
    `,
    [accountId],
  );
  assert.equal(after?.settled, '70');
});

test('USG-286 headroom is answered while another transaction holds the finance lock and the payer', async () => {
  const { userId } = await fundedAccount(t, { account: 100_000n });
  const checkHeadroom = operation(entries.composition, 'checkHeadroom');
  let held: () => void = () => undefined;
  const holding = new Promise<void>((resolve) => {
    held = resolve;
  });
  let release: () => void = () => undefined;
  const answered = new Promise<void>((resolve) => {
    release = resolve;
  });
  const holder = run(t.db, async (tx, fin) => {
    await lockPayer(tx, fin, userId);
    held();
    await answered;
  });
  await holding;
  try {
    assert.deepEqual(
      await checkHeadroom(t.db, {
        userId,
        mode: 'scripted',
        purpose: 'opening',
        allocations: [alloc(ROUTE_A, 100n)],
      }),
      { kind: 'ok' },
    );
  } finally {
    release();
    await holder;
  }
});
