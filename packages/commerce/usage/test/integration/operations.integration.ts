import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import {
  bindExecution,
  clearance,
  closeOperation,
  financeTransaction,
  openOperation,
  readOperation,
  releaseAttempt,
  reserveAttempt,
  settleAttempt,
  type OpenInput,
} from '../../src/composition/index.js';
import { acknowledgeFlag } from '../../src/account-administration.js';
import { countOperations } from '../../src/index.js';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';
import { must } from '../fixtures/must.js';
import {
  authorized,
  fundedAccount,
  openBound,
  reserved,
  run,
  show,
  tomorrow,
} from '../fixtures/usage.js';

let t: TestDatabase;
before(async () => {
  t = await createTestDatabase();
});
after(async () => {
  await t.close();
});

const opening = (
  accountId: string,
  overrides: Partial<OpenInput> = {},
): OpenInput => ({
  taskKey: `task/${randomUUID()}`,
  mode: 'scripted',
  accountId,
  capMicrousd: 1_000n,
  maxAttempts: 2,
  deadline: tomorrow(),
  actorId: 'actor',
  purpose: 'opening',
  storyId: 'story-1',
  ...overrides,
});

const held = async (accountId: string) =>
  (
    await t.admin.query<{ held: string }>(
      'select held_microusd::text as held from usage_total where account_id = $1 and day is null',
      [accountId],
    )
  ).rows[0]?.held;

test('USG-9 opening holds the whole cap against the account and the platform at once', async () => {
  const { accountId } = await fundedAccount(t);
  const platformBefore =
    (
      await t.admin.query<{ held: string }>(
        "select held_microusd as held from usage_total where mode = 'scripted' and account_id is null and day is null",
      )
    ).rows[0]?.held ?? '0';
  const opened = await run(t.db, (tx, fin) =>
    openOperation(tx, fin, opening(accountId, { capMicrousd: 700n })),
  );
  assert.equal(opened.status, 'opened');
  assert.equal(await held(accountId), '700');
  const platformAfter = (
    await t.admin.query<{ held: string }>(
      "select held_microusd as held from usage_total where mode = 'scripted' and account_id is null and day is null",
    )
  ).rows[0]?.held;
  assert.equal(BigInt(must(platformAfter)) - BigInt(platformBefore), 700n);
  const view = await readOperation(t.db, {
    operationId: (opened as { operationId: string }).operationId,
  });
  assert.equal(view?.purpose, 'opening');
  assert.equal(view.storyId, 'story-1');
  assert.equal(view.actorId, 'actor');
});

test('USG-11 the same task key returns the operation, or conflict when an input differs', async () => {
  const { accountId } = await fundedAccount(t);
  const input = opening(accountId);
  const first = await run(t.db, (tx, fin) => openOperation(tx, fin, input));
  const again = await run(t.db, (tx, fin) =>
    openOperation(tx, fin, {
      ...input,
      deadline: new Date(input.deadline).toISOString(),
    }),
  );
  assert.deepEqual(again, { ...first, status: 'existing' });
  for (const change of [
    { capMicrousd: 999n },
    { purpose: 'other' },
    { storyId: null },
    { maxAttempts: 3 },
    { deadline: new Date(Date.now() + 172_800_000).toISOString() },
  ]) {
    assert.deepEqual(
      await run(t.db, (tx, fin) =>
        openOperation(tx, fin, { ...input, ...change }),
      ),
      { status: 'conflict' },
      show(change),
    );
  }
  assert.equal(await held(accountId), '1000');
});

test('USG-14 an operation binds to one execution, once', async () => {
  const { accountId } = await fundedAccount(t);
  const opened = await run(t.db, (tx, fin) =>
    openOperation(tx, fin, opening(accountId)),
  );
  const { operationId } = opened as { operationId: string };
  const bind = (execution: string) =>
    run(t.db, (tx, fin) => bindExecution(tx, fin, { operationId, execution }));
  assert.deepEqual(await bind('exec-1'), { status: 'bound' });
  assert.deepEqual(await bind('exec-1'), { status: 'bound' });
  assert.deepEqual(await bind('exec-2'), { status: 'conflict' });
  assert.equal(
    (await readOperation(t.db, { operationId }))?.execution,
    'exec-1',
  );
});

test('USG-15 calls naming another execution, or coming before any binding, are refused', async () => {
  const { accountId } = await fundedAccount(t);
  const opened = await run(t.db, (tx, fin) =>
    openOperation(tx, fin, opening(accountId)),
  );
  const { operationId } = opened as { operationId: string };
  const reserve = (execution: string) =>
    run(t.db, (tx, fin) =>
      reserveAttempt(tx, fin, {
        operationId,
        execution,
        attemptKey: 'k',
        source: 'llm',
        provider: 'p',
        item: 'i',
        amountMicrousd: 1n,
      }),
    );
  const mismatch = { status: 'denied', reason: 'execution_mismatch' };
  assert.deepEqual(await reserve('exec-1'), mismatch, 'before binding');
  await run(t.db, (tx, fin) =>
    bindExecution(tx, fin, { operationId, execution: 'exec-1' }),
  );
  assert.deepEqual(await reserve('exec-2'), mismatch);
  const attemptId = await reserved(t.db, operationId, 10n);
  assert.deepEqual(
    await run(t.db, (tx, fin) =>
      releaseAttempt(tx, fin, { attemptId, execution: 'exec-2' }),
    ),
    mismatch,
  );
  assert.deepEqual(
    await run(t.db, (tx, fin) =>
      closeOperation(tx, fin, {
        operationId,
        execution: 'exec-2',
        outcome: 'failed',
      }),
    ),
    mismatch,
  );
  assert.deepEqual(
    await run(t.db, (tx, fin) =>
      closeOperation(tx, fin, {
        operationId,
        execution: null,
        outcome: 'failed',
      }),
    ),
    mismatch,
  );
  const view = await readOperation(t.db, { operationId });
  assert.equal(view?.closedAt, null);
  assert.equal(view.attempts[0]?.state, 'reserved');
});

test('USG-15 an operation that was never bound closes without an execution', async () => {
  const { accountId } = await fundedAccount(t);
  const opened = await run(t.db, (tx, fin) =>
    openOperation(tx, fin, opening(accountId)),
  );
  const { operationId } = opened as { operationId: string };
  assert.deepEqual(
    await run(t.db, (tx, fin) =>
      closeOperation(tx, fin, {
        operationId,
        execution: 'exec-1',
        outcome: 'failed',
      }),
    ),
    { status: 'denied', reason: 'execution_mismatch' },
  );
  assert.deepEqual(
    await run(t.db, (tx, fin) =>
      closeOperation(tx, fin, {
        operationId,
        execution: null,
        outcome: 'failed',
      }),
    ),
    { status: 'closed' },
  );
  assert.equal(await held(accountId), '0');
});

test('USG-33 closing releases reserved attempts and the remainder; authorized ones stay held', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, {
    cap: 1_000n,
    maxAttempts: 3,
  });
  const sent = await authorized(t.db, operationId, 300n);
  const unsent = await reserved(t.db, operationId, 200n);
  const close = (outcome: 'delivered' | 'failed') =>
    run(t.db, (tx, fin) =>
      closeOperation(tx, fin, { operationId, execution: 'exec-1', outcome }),
    );
  assert.deepEqual(await close('delivered'), { status: 'closed' });
  assert.deepEqual(await close('delivered'), { status: 'closed' });
  assert.deepEqual(await close('failed'), { status: 'conflict' });
  const view = await readOperation(t.db, { operationId });
  assert.deepEqual(
    view?.attempts.map((a) => [a.attemptId, a.state]),
    [
      [sent, 'authorized'],
      [unsent, 'released'],
    ],
  );
  assert.equal(view.heldMicrousd, 300n);
  assert.equal(view.unreservedMicrousd, 0n);
  assert.equal(view.outcome, 'delivered');
  assert.equal(await held(accountId), '300');
});

test('USG-34 clearance names every reason until the operation is closed and settled with no open flag', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, {
    cap: 1_000n,
    maxAttempts: 3,
  });
  const sent = await authorized(t.db, operationId, 100n);
  await reserved(t.db, operationId, 100n);
  const cleared = () => clearance(t.db, operationId);
  assert.deepEqual(await cleared(), {
    status: 'blocked',
    reasons: ['operation_open', 'attempt_reserved', 'attempt_authorized'],
  });
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );
  assert.deepEqual(await cleared(), {
    status: 'blocked',
    reasons: ['attempt_authorized'],
  });
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId: sent,
      outcome: {
        kind: 'charged',
        costUsd: '0.0002',
        effectId: `e-${randomUUID()}`,
      },
    }),
  );
  assert.deepEqual(
    await cleared(),
    { status: 'blocked', reasons: ['flag_unresolved'] },
    'overrun',
  );
  await run(t.db, (tx, fin) =>
    acknowledgeFlag(tx, fin, {
      attemptId: sent,
      flag: 'overrun',
      operatorId: 'op',
      reason: 'checked',
    }),
  );
  assert.deepEqual(await cleared(), { status: 'clear' });
  assert.deepEqual(await clearance(t.db, randomUUID()), {
    status: 'blocked',
    reasons: ['operation_missing'],
  });
});

test('USG-42 while open, settled plus held equals the cap', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, {
    cap: 1_000n,
    maxAttempts: 3,
  });
  const a = await authorized(t.db, operationId, 400n);
  await reserved(t.db, operationId, 300n);
  await run(t.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId: a,
      outcome: {
        kind: 'charged',
        costUsd: '0.0001234',
        effectId: `e-${randomUUID()}`,
      },
    }),
  );
  const view = must(await readOperation(t.db, { operationId }));
  assert.equal(view.settledMicrousd, 124n);
  assert.equal(view.settledMicrousd + view.heldMicrousd, 1_000n);
  assert.equal(
    view.reservedMicrousd + view.unreservedMicrousd,
    view.heldMicrousd,
  );
});

test('USG-43 concurrent openings never exceed a limit', async () => {
  const { accountId } = await fundedAccount(t, { account: 1_000n });
  const results = await Promise.all(
    Array.from({ length: 10 }, () =>
      financeTransaction(t.db, (tx, fin) =>
        openOperation(tx, fin, opening(accountId, { capMicrousd: 300n })),
      ),
    ),
  );
  const opened = results.filter(
    (r) => r.status === 'committed' && r.value.status === 'opened',
  );
  assert.equal(opened.length, 3, show(results));
  assert.equal(await held(accountId), '900');
});

test('USG-44 USG-48 a caller waiting longer than the lock wait is refused with busy', async () => {
  const blocker = new Client({
    connectionString: must(
      process.env.USAGE_TEST_ADMIN_URL,
      'USAGE_TEST_ADMIN_URL',
    ).replace(/\/[^/]*$/, `/${must(t.admin.database, 'database name')}`),
  });
  await blocker.connect();
  try {
    await blocker.query('begin');
    await blocker.query('select pg_advisory_xact_lock(714092631)');
    const started = Date.now();
    const result = await financeTransaction(t.db, () => Promise.resolve('ran'));
    assert.deepEqual(result, { status: 'denied', reason: 'busy' });
    assert.ok(Date.now() - started >= 900);
  } finally {
    await blocker.query('rollback');
    await blocker.end();
  }
  assert.deepEqual(
    await financeTransaction(t.db, () => Promise.resolve('ran')),
    {
      status: 'committed',
      value: 'ran',
    },
  );
});

test('USG-46 inputs outside their bounds are refused with invalid_input and write nothing', async () => {
  const { accountId } = await fundedAccount(t);
  for (const bad of [
    { capMicrousd: 0n },
    { capMicrousd: 2n ** 63n },
    { maxAttempts: 0 },
    { maxAttempts: 1001 },
    { taskKey: '' },
    { taskKey: 'é'.repeat(129) },
    { purpose: 'x'.repeat(257) },
  ]) {
    assert.deepEqual(
      await run(t.db, (tx, fin) =>
        openOperation(tx, fin, opening(accountId, bad)),
      ),
      { status: 'denied', reason: 'invalid_input' },
      show(bad),
    );
  }
  assert.equal(await held(accountId), undefined);
  const operationId = await openBound(t.db, accountId);
  assert.deepEqual(
    await run(t.db, (tx, fin) =>
      reserveAttempt(tx, fin, {
        operationId,
        execution: 'exec-1',
        attemptKey: 'k',
        source: 's'.repeat(257),
        provider: 'p',
        item: 'i',
        amountMicrousd: 1n,
      }),
    ),
    { status: 'denied', reason: 'invalid_input' },
  );
});

test("USG-51 countOperations counts the account's operations of the mode opened today, not failed ones", async () => {
  const { userId, accountId } = await fundedAccount(t);
  const open = async () => {
    const opened = await run(t.db, (tx, fin) =>
      openOperation(tx, fin, opening(accountId)),
    );
    return (opened as { operationId: string }).operationId;
  };
  const close = (operationId: string, outcome: 'delivered' | 'failed') =>
    run(t.db, (tx, fin) =>
      closeOperation(tx, fin, { operationId, execution: null, outcome }),
    );
  await open();
  await close(await open(), 'delivered');
  await close(await open(), 'failed');
  const yesterday = await open();
  await t.admin.query(
    'update usage_operation set opened_day = opened_day - 1 where id = $1',
    [yesterday],
  );
  await openBound(t.db, (await fundedAccount(t)).accountId);

  const count = (user: string, mode: 'scripted' | 'live') =>
    t.db.transaction((tx) => countOperations(tx, { userId: user, mode }));
  const { rows } = await t.admin.query<{ ends: Date }>(
    `select (((now() at time zone 'Europe/Vilnius')::date + 1)::timestamp
       at time zone 'Europe/Vilnius') as ends`,
  );
  const dayEndsAt = must(rows[0]).ends.toISOString();
  assert.deepEqual(await count(userId, 'scripted'), {
    status: 'counted',
    count: 2,
    dayEndsAt,
  });
  assert.deepEqual(await count(userId, 'live'), {
    status: 'counted',
    count: 0,
    dayEndsAt,
  });
  assert.deepEqual(await count('user-without-account', 'scripted'), {
    status: 'counted',
    count: 0,
    dayEndsAt,
  });
  assert.deepEqual(await count('', 'scripted'), {
    status: 'denied',
    reason: 'invalid_input',
  });
});
