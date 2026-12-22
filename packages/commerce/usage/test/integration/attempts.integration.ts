import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import {
  acknowledgeFlag,
  resolveAttempt,
} from '../../src/account-administration.js';
import {
  authorizeAttempt,
  closeOperation,
  financeTransaction,
  readOperation,
  settleAttempt,
  type Outcome,
} from '../../src/composition/index.js';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';
import { freeze } from '../fixtures/freeze.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { must } from '../fixtures/must.js';
import {
  authorized,
  fundedAccount,
  openBound,
  reserved,
  run,
  show,
} from '../fixtures/usage.js';

let t: TestDatabase;
before(async () => {
  t = await createTestDatabase();
});
after(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

const effect = () => `gen-${randomUUID()}`;
/** Moves an operation's deadline into the past, by the database's own clock. */
const expire = (operationId: string) =>
  t.admin.query(
    "update usage_operation set deadline = now() - interval '1 second' where id = $1",
    [operationId],
  );
const settle = (attemptId: string, outcome: Outcome) =>
  run(t.db, (tx, fin) => settleAttempt(tx, fin, { attemptId, outcome }));
const view = async (operationId: string) =>
  must(await readOperation(t.db, { operationId }));
const attemptOf = async (operationId: string, attemptId: string) =>
  must(
    (await view(operationId)).attempts.find((a) => a.attemptId === attemptId),
  );

test('USG-19 only one call authorizes an attempt, however many race', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const attemptId = await reserved(t.db, operationId, 100n);
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      financeTransaction(t.db, (tx, fin) =>
        authorizeAttempt(tx, fin, { attemptId, execution: 'exec-1' }),
      ),
    ),
  );
  const statuses = results.map((r) =>
    r.status === 'committed' ? r.value.status : r.status,
  );
  assert.equal(
    statuses.filter((s) => s === 'authorized').length,
    1,
    show(results),
  );
  assert.equal(
    statuses.filter((s) => s === 'not_reserved').length,
    7,
    show(results),
  );
});

test('USG-26 one identity is recorded once; a second attempt naming it settles without it', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const first = await authorized(t.db, operationId, 100n);
  const second = await authorized(t.db, operationId, 100n);
  const id = effect();
  await settle(first, { kind: 'charged', costUsd: '0.0001', effectId: id });
  assert.deepEqual(await settle(second, { kind: 'unknown', effectId: id }), {
    status: 'held',
    flags: ['unknown_outcome'],
  });
  assert.deepEqual(
    await settle(second, { kind: 'charged', costUsd: '0.0001', effectId: id }),
    { status: 'settled', flags: [] },
  );
  const op = await view(operationId);
  assert.equal(op.settledMicrousd, 200n);
  assert.equal(
    must(op.attempts.find((a) => a.attemptId === second)).effectId,
    null,
  );
});

test('USG-27 a repeated settlement changes nothing; a different one keeps the cost and is flagged', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 300n);
  const id = effect();
  await settle(attemptId, {
    kind: 'charged',
    costUsd: '0.00020',
    effectId: id,
  });
  assert.deepEqual(
    await settle(attemptId, {
      kind: 'charged',
      costUsd: '0.0002',
      effectId: id,
    }),
    { status: 'settled', flags: [] },
  );
  assert.deepEqual(await settle(attemptId, { kind: 'unknown' }), {
    status: 'settled',
    flags: [],
  });
  assert.deepEqual(
    await settle(attemptId, {
      kind: 'charged',
      costUsd: '0.0009',
      effectId: id,
    }),
    {
      status: 'settled',
      flags: ['amount_conflict'],
    },
  );
  const attempt = await attemptOf(operationId, attemptId);
  assert.equal(attempt.costUsd, '0.0002');
  assert.equal((await view(operationId)).settledMicrousd, 200n);
  const { rows } = await t.admin.query(
    'select kind, cost_usd::text as cost from usage_settlement where attempt_id = $1 order by recorded_at',
    [attemptId],
  );
  assert.deepEqual(rows, [
    { kind: 'charged', cost: '0.0002' },
    { kind: 'charged', cost: '0.0009' },
  ]);
});

test('USG-28 only an authorized attempt settles; settlement is accepted after the deadline, closure and a freeze', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const unsent = await reserved(t.db, operationId, 100n);
  assert.deepEqual(
    await settle(unsent, {
      kind: 'charged',
      costUsd: '0.0001',
      effectId: effect(),
    }),
    {
      status: 'denied',
      reason: 'not_authorized',
    },
  );
  const sent = await authorized(t.db, operationId, 100n);
  await expire(operationId);
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );
  await freeze(t, accountId);
  assert.deepEqual(
    await settle(sent, {
      kind: 'charged',
      costUsd: '0.0001',
      effectId: effect(),
    }),
    { status: 'settled', flags: [] },
  );
  assert.deepEqual(
    await settle(unsent, {
      kind: 'charged',
      costUsd: '0.0001',
      effectId: effect(),
    }),
    {
      status: 'denied',
      reason: 'not_authorized',
    },
  );
});

test('USG-29 measurements are stored and reported as given, and never change the cost', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, {
    allocations: [
      {
        source: 'llm',
        provider: 'openrouter',
        item: 'model-a',
        maxMicrousd: 500n,
      },
      {
        source: 'image',
        provider: 'openrouter',
        item: 'model-a',
        maxMicrousd: 500n,
      },
    ],
  });
  const text = await authorized(t.db, operationId, 300n, 'llm');
  const image = await authorized(t.db, operationId, 300n, 'image');
  await settle(text, {
    kind: 'charged',
    costUsd: '0.0001',
    effectId: effect(),
    measurements: { input_tokens: 1200, output_tokens: 300 },
  });
  await settle(image, {
    kind: 'charged',
    costUsd: '0.0002',
    effectId: effect(),
    measurements: { images: 1 },
  });
  const op = await view(operationId);
  assert.deepEqual(
    op.attempts.map((a) => [a.source, a.measurements, a.costMicrousd]),
    [
      ['llm', { input_tokens: 1200, output_tokens: 300 }, 100n],
      ['image', { images: 1 }, 200n],
    ],
  );
  const tooMany = Object.fromEntries(
    Array.from({ length: 21 }, (_, i) => [`m${String(i)}`, i]),
  );
  const third = await authorized(t.db, operationId, 100n);
  assert.deepEqual(
    await settle(third, {
      kind: 'charged',
      costUsd: '0.0001',
      effectId: effect(),
      measurements: tooMany,
    }),
    {
      status: 'denied',
      reason: 'invalid_input',
    },
  );
});

test('USG-31 an operator resolves an authorized attempt with evidence, recording who and why', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 500n);
  await settle(attemptId, { kind: 'unknown' });
  const resolved = await run(t.db, (tx, fin) =>
    resolveAttempt(tx, fin, {
      attemptId,
      outcome: { kind: 'charged', costUsd: '0.00031', effectId: effect() },
      operatorId: 'operator-3',
      reason: 'provider generation record',
    }),
  );
  assert.deepEqual(resolved, { status: 'settled', flags: [] });
  assert.equal((await view(operationId)).settledMicrousd, 310n);
  assert.equal(
    (await attemptOf(operationId, attemptId)).settledBy,
    'operator-3',
  );
  const { rows } = await t.admin.query(
    "select reporter, reason from usage_settlement where attempt_id = $1 and kind = 'charged'",
    [attemptId],
  );
  assert.deepEqual(rows, [
    { reporter: 'operator-3', reason: 'provider generation record' },
  ]);
  const unsent = await reserved(t.db, operationId, 10n);
  assert.deepEqual(
    await run(t.db, (tx, fin) =>
      resolveAttempt(tx, fin, {
        attemptId: unsent,
        outcome: { kind: 'not_charged', effectId: effect() },
        operatorId: 'o',
        reason: 'r',
      }),
    ),
    { status: 'denied', reason: 'not_authorized' },
  );
});

test('USG-32 an operator acknowledges a flag without changing money', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 100n);
  await settle(attemptId, {
    kind: 'charged',
    costUsd: '0.0002',
    effectId: effect(),
  });
  const before = await view(operationId);
  const ack = (
    flag: 'overrun' | 'amount_conflict',
    operatorId = 'operator-3',
  ) =>
    run(t.db, (tx, fin) =>
      acknowledgeFlag(tx, fin, {
        attemptId,
        flag,
        operatorId,
        reason: 'invoice checked',
      }),
    );
  assert.deepEqual(await ack('overrun'), { status: 'acknowledged' });
  // Who acknowledged it first stays on record.
  assert.deepEqual(await ack('overrun', 'operator-4'), {
    status: 'acknowledged',
  });
  assert.deepEqual(await ack('amount_conflict'), {
    status: 'denied',
    reason: 'flag_missing',
  });
  const after = await view(operationId);
  assert.deepEqual(
    [after.settledMicrousd, after.heldMicrousd],
    [before.settledMicrousd, before.heldMicrousd],
  );
  assert.deepEqual(must(after.attempts[0]).flags, []);
  const { rows } = await t.admin.query(
    'select resolved_by, reason from usage_flag where attempt_id = $1',
    [attemptId],
  );
  assert.deepEqual(rows, [
    { resolved_by: 'operator-3', reason: 'invoice checked' },
  ]);
});

const priced = (value: object): Outcome => z.custom<Outcome>().parse(value);
const stored = async (attemptId: string) => {
  const { rows } = await t.db.execute(
    sql`select cost_basis, effect_id, cost_microusd::text as cost,
          reconcile_after is not null as due
        from usage_attempt where id = ${attemptId}`,
  );
  return rows[0];
};

test('USG-27 USG-68 an estimate never replaces a cost and may only add the missing identity', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 400n);
  const estimate = (costUsd: string, effectId: string | null) =>
    settle(
      attemptId,
      priced({ kind: 'charged', costUsd, effectId, basis: 'estimated' }),
    );
  await estimate('0.0004', null);
  const id = effect();
  assert.deepEqual(await estimate('0.0001', id), {
    status: 'settled',
    flags: [],
  });
  assert.deepEqual(await stored(attemptId), {
    cost_basis: 'estimated',
    effect_id: id,
    cost: '400',
    due: true,
  });
});

test('USG-22 USG-24 a settlement that names no identity keeps the one already reported', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 400n);
  const id = effect();
  await settle(attemptId, { kind: 'unknown', effectId: id });
  // Its own identity is not another attempt's: the second report is recorded with it.
  await settle(attemptId, { kind: 'unknown', effectId: id });
  await settle(
    attemptId,
    priced({
      kind: 'charged',
      costUsd: '0.0004',
      effectId: null,
      basis: 'estimated',
    }),
  );
  assert.deepEqual(await stored(attemptId), {
    cost_basis: 'estimated',
    effect_id: id,
    cost: '400',
    due: true,
  });
  const { rows } = await t.admin.query<{ effect_id: string | null }>(
    'select effect_id from usage_settlement where attempt_id = $1 order by recorded_at',
    [attemptId],
  );
  assert.deepEqual(
    rows.map((row) => row.effect_id),
    [id, id, null],
  );
});
