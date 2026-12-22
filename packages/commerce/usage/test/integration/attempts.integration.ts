import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import {
  authorizeAttempt,
  closeOperation,
  financeTransaction,
  readOperation,
  recordEffect,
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

test('USG-28 only an authorized attempt settles; settlement is accepted after the deadline, closure and a freeze', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const unsent = await reserved(t.db, operationId, 100n);
  assert.deepEqual(
    await settle(unsent, {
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
      costUsd: '0.0001',
      effectId: effect(),
    }),
    { status: 'settled', warnings: [] },
  );
  assert.deepEqual(
    await settle(unsent, {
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
    costUsd: '0.0001',
    effectId: effect(),
    measurements: { input_tokens: 1200, output_tokens: 300 },
  });
  await settle(image, {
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
    settle(attemptId, priced({ costUsd, effectId, basis: 'estimated' }));
  await estimate('0.0004', null);
  const id = effect();
  assert.deepEqual(await estimate('0.0001', id), {
    status: 'settled',
    warnings: [],
  });
  assert.deepEqual(await stored(attemptId), {
    cost_basis: 'estimated',
    effect_id: id,
    cost: '400',
    due: true,
  });
});

test('USG-22 USG-24 a settlement that names no identity keeps the one already recorded', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 400n);
  const id = effect();
  await run(t.db, (tx, fin) =>
    recordEffect(tx, fin, { attemptId, effectId: id }),
  );
  await settle(
    attemptId,
    priced({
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
});
