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
  releaseAttempt,
  reserveAttempt,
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
const authorize = (attemptId: string) =>
  run(t.db, (tx, fin) =>
    authorizeAttempt(tx, fin, { attemptId, execution: 'exec-1' }),
  );
const reserve = (
  operationId: string,
  amount: bigint,
  attemptKey = `k-${randomUUID()}`,
) =>
  run(t.db, (tx, fin) =>
    reserveAttempt(tx, fin, {
      operationId,
      execution: 'exec-1',
      attemptKey,
      source: 'llm',
      provider: 'openrouter',
      item: 'model-a',
      amountMicrousd: amount,
    }),
  );
const view = async (operationId: string) =>
  must(await readOperation(t.db, { operationId }));
const attemptOf = async (operationId: string, attemptId: string) =>
  must(
    (await view(operationId)).attempts.find((a) => a.attemptId === attemptId),
  );

test('USG-16 a reservation records the call and moves its amount from unreserved to reserved', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, {
    allocations: [
      {
        source: 'image',
        provider: 'openrouter',
        item: 'model-a',
        maxMicrousd: 1_000n,
      },
    ],
  });
  const attemptId = await reserved(t.db, operationId, 250n, 'call-1', 'image');
  const op = await view(operationId);
  assert.equal(op.reservedMicrousd, 250n);
  assert.equal(op.unreservedMicrousd, 750n);
  assert.equal(op.heldMicrousd, 1_000n);
  assert.deepEqual(
    (({ attemptKey, source, provider, item, state, amountMicrousd }) => ({
      attemptKey,
      source,
      provider,
      item,
      state,
      amountMicrousd,
    }))(must(op.attempts.find((a) => a.attemptId === attemptId))),
    {
      attemptKey: 'call-1',
      source: 'image',
      provider: 'openrouter',
      item: 'model-a',
      state: 'reserved',
      amountMicrousd: 250n,
    },
  );
});

test('USG-17 a reservation is refused past the envelope, the attempt limit, the deadline, closure or a freeze', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, {
    cap: 500n,
    maxAttempts: 2,
  });
  assert.deepEqual(await reserve(operationId, 501n), {
    status: 'denied',
    reason: 'envelope_exceeded',
  });
  await reserved(t.db, operationId, 200n);
  await reserved(t.db, operationId, 200n);
  assert.deepEqual(await reserve(operationId, 1n), {
    status: 'denied',
    reason: 'attempts_exhausted',
  });

  const expiring = await openBound(t.db, accountId);
  await expire(expiring);
  assert.deepEqual(await reserve(expiring, 1n), {
    status: 'denied',
    reason: 'operation_expired',
  });

  const closing = await openBound(t.db, accountId);
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId: closing,
      execution: 'exec-1',
      outcome: 'failed',
    }),
  );
  assert.deepEqual(await reserve(closing, 1n), {
    status: 'denied',
    reason: 'operation_closed',
  });

  const disabled = await openBound(t.db, accountId);
  await freeze(t, accountId);
  assert.deepEqual(await reserve(disabled, 1n), {
    status: 'denied',
    reason: 'frozen',
  });
  assert.equal((await view(disabled)).attempts.length, 0);
});

test('USG-18 reserving an attempt key again returns the attempt, or conflict when it differs', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const first = await reserve(operationId, 100n, 'call-1');
  assert.deepEqual(await reserve(operationId, 100n, 'call-1'), {
    ...first,
    status: 'existing',
  });
  assert.deepEqual(await reserve(operationId, 101n, 'call-1'), {
    status: 'conflict',
  });
  assert.equal((await view(operationId)).reservedMicrousd, 100n);
});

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

test('USG-20 authorization is refused after the deadline, after closure or while frozen, leaving the attempt reserved', async () => {
  const { accountId } = await fundedAccount(t);
  const expiring = await openBound(t.db, accountId);
  const late = await reserved(t.db, expiring, 10n);
  await expire(expiring);
  assert.deepEqual(await authorize(late), {
    status: 'denied',
    reason: 'operation_expired',
  });
  assert.equal((await attemptOf(expiring, late)).state, 'reserved');

  const operationId = await openBound(t.db, accountId);
  const attemptId = await reserved(t.db, operationId, 10n);
  await freeze(t, accountId);
  assert.deepEqual(await authorize(attemptId), {
    status: 'denied',
    reason: 'frozen',
  });
  assert.equal((await attemptOf(operationId, attemptId)).state, 'reserved');
  await freeze(t, accountId, false);
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'failed',
    }),
  );
  assert.deepEqual(
    await authorize(attemptId),
    { status: 'not_reserved' },
    'closing released it',
  );
});

test('USG-21 only a reserved attempt is released, and its amount returns to the operation', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await reserved(t.db, operationId, 300n);
  const release = (id: string) =>
    run(t.db, (tx, fin) =>
      releaseAttempt(tx, fin, { attemptId: id, execution: 'exec-1' }),
    );
  assert.deepEqual(await release(attemptId), { status: 'released' });
  assert.deepEqual(await release(attemptId), { status: 'not_reserved' });
  assert.equal((await view(operationId)).unreservedMicrousd, 1_000n);
  const sent = await authorized(t.db, operationId, 300n);
  assert.deepEqual(await release(sent), { status: 'not_reserved' });
  assert.equal((await attemptOf(operationId, sent)).state, 'authorized');
});

test('USG-21 an authorized attempt is released once, only on proof it was not sent and with no sign of a send', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const releaseUnsent = (id: string) =>
    run(t.db, (tx, fin) =>
      releaseAttempt(tx, fin, {
        attemptId: id,
        execution: 'exec-1',
        notSent: true,
      }),
    );
  const unsent = await authorized(t.db, operationId, 300n);
  assert.deepEqual(await releaseUnsent(unsent), { status: 'released' });
  assert.deepEqual(await releaseUnsent(unsent), { status: 'not_reserved' });
  assert.equal((await attemptOf(operationId, unsent)).state, 'released');
  assert.equal((await view(operationId)).unreservedMicrousd, 1_000n);
  assert.deepEqual(
    await settle(unsent, { kind: 'unknown' }),
    { status: 'denied', reason: 'not_authorized' },
    'a released attempt settles no more',
  );

  const reported = await authorized(t.db, operationId, 300n);
  await settle(reported, { kind: 'unknown' });
  assert.deepEqual(await releaseUnsent(reported), { status: 'not_reserved' });
  const identified = await authorized(t.db, operationId, 300n);
  await settle(identified, { kind: 'unknown', effectId: effect() });
  assert.deepEqual(await releaseUnsent(identified), { status: 'not_reserved' });
  assert.equal((await attemptOf(operationId, identified)).state, 'authorized');
});

test('USG-22 USG-41 a charge books the exact cost rounded up once and returns the rest of the reservation', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 600n);
  const id = effect();
  assert.deepEqual(
    await settle(attemptId, {
      kind: 'charged',
      costUsd: '0.0001230001',
      effectId: id,
    }),
    {
      status: 'settled',
      flags: [],
    },
  );
  const attempt = await attemptOf(operationId, attemptId);
  assert.equal(attempt.costUsd, '0.0001230001');
  assert.equal(attempt.costMicrousd, 124n);
  assert.equal(attempt.effectId, id);
  const op = await view(operationId);
  assert.equal(op.settledMicrousd, 124n);
  assert.equal(op.reservedMicrousd, 0n);
  assert.equal(op.unreservedMicrousd, 876n);
});

test("USG-23 a zero settlement needs the provider's effect identity", async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId);
  const attemptId = await authorized(t.db, operationId, 100n);
  assert.deepEqual(
    await settle(attemptId, { kind: 'not_charged', effectId: null }),
    {
      status: 'denied',
      reason: 'evidence_required',
    },
  );
  assert.equal((await attemptOf(operationId, attemptId)).state, 'authorized');
  assert.equal((await view(operationId)).reservedMicrousd, 100n);
  assert.deepEqual(
    await settle(attemptId, { kind: 'not_charged', effectId: effect() }),
    { status: 'settled', flags: [] },
  );
  assert.equal((await attemptOf(operationId, attemptId)).costMicrousd, 0n);
});

test('USG-24 an unknown outcome keeps the whole reservation held, shows a reported identity, until a later settlement resolves it', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 400n);
  assert.deepEqual(await settle(attemptId, { kind: 'unknown' }), {
    status: 'held',
    flags: ['unknown_outcome'],
  });
  const id = effect();
  assert.deepEqual(await settle(attemptId, { kind: 'unknown', effectId: id }), {
    status: 'held',
    flags: ['unknown_outcome'],
  });
  assert.equal((await attemptOf(operationId, attemptId)).effectId, id);
  const other = await authorized(t.db, operationId, 100n);
  assert.deepEqual(await settle(other, { kind: 'unknown', effectId: id }), {
    status: 'held',
    flags: ['unknown_outcome'],
  });
  await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );
  assert.equal((await view(operationId)).heldMicrousd, 500n);
  assert.deepEqual(
    await settle(attemptId, {
      kind: 'charged',
      costUsd: '0.0002',
      effectId: effect(),
    }),
    {
      status: 'settled',
      flags: [],
    },
  );
  const op = await view(operationId);
  assert.equal(op.heldMicrousd, 100n);
  assert.equal(op.settledMicrousd, 200n);
});

test('USG-25 a cost above the reservation is booked in full and flagged overrun', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 100n);
  assert.deepEqual(
    await settle(attemptId, {
      kind: 'charged',
      costUsd: '0.0015',
      effectId: effect(),
    }),
    {
      status: 'settled',
      flags: ['overrun'],
    },
  );
  const op = await view(operationId);
  assert.equal(op.settledMicrousd, 1_500n);
  assert.equal(op.heldMicrousd, 0n);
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

test('USG-70 releasing and closing are accepted while frozen', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const unsent = await reserved(t.db, operationId, 100n);
  await freeze(t, accountId);
  const released = await run(t.db, (tx, fin) =>
    releaseAttempt(tx, fin, { attemptId: unsent, execution: 'exec-1' }),
  );
  assert.equal(released.status, 'released');
  const closed = await run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'failed',
    }),
  );
  assert.equal(closed.status, 'closed');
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

test('USG-30 a flagged attempt restricts nothing else', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, {
    cap: 1_000n,
    maxAttempts: 3,
  });
  const unknown = await authorized(t.db, operationId, 100n);
  await settle(unknown, { kind: 'unknown' });
  const overrun = await authorized(t.db, operationId, 100n);
  await settle(overrun, {
    kind: 'charged',
    costUsd: '0.0002',
    effectId: effect(),
  });
  const next = await authorized(t.db, operationId, 100n);
  assert.deepEqual(
    await settle(next, {
      kind: 'charged',
      costUsd: '0.0001',
      effectId: effect(),
    }),
    { status: 'settled', flags: [] },
  );
  const other = await openBound(t.db, accountId);
  assert.ok((await authorized(t.db, other, 100n)).length > 0);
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
  const ack = (flag: 'overrun' | 'amount_conflict') =>
    run(t.db, (tx, fin) =>
      acknowledgeFlag(tx, fin, {
        attemptId,
        flag,
        operatorId: 'operator-3',
        reason: 'invoice checked',
      }),
    );
  assert.deepEqual(await ack('overrun'), { status: 'acknowledged' });
  assert.deepEqual(await ack('overrun'), { status: 'acknowledged' });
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

test('USG-22 USG-68 an estimate without a provider identity settles at once and is not looked up', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 400n);
  assert.deepEqual(
    await settle(
      attemptId,
      priced({
        kind: 'charged',
        costUsd: '0.0004',
        effectId: null,
        basis: 'estimated',
      }),
    ),
    { status: 'settled', flags: [] },
  );
  assert.deepEqual(await stored(attemptId), {
    cost_basis: 'estimated',
    effect_id: null,
    cost: '400',
    due: false,
  });
});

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

test('USG-68 a reported cost is never due for a read', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 400n);
  await settle(attemptId, {
    kind: 'charged',
    costUsd: '0.0001',
    effectId: effect(),
  });
  assert.equal((await stored(attemptId))?.due, false);
});

test('USG-22 a settlement that names no identity keeps the one already reported', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 400n);
  const id = effect();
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
});
