import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import {
  acknowledgeFlag,
  setAccountEnabled,
} from '../../src/account-administration.js';
import {
  attemptClearance,
  authorizeAttempt,
  clearance,
  closeOperation,
  deliverability,
  readOperation,
  releaseAttempt,
  reserveAttempt,
  settleAttempt,
  type Outcome,
} from '../../src/composition/index.js';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { must } from '../fixtures/must.js';
import {
  authorized,
  fundedAccount,
  openBound,
  reserved,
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

const effect = () => `gen-${randomUUID()}`;
const settle = (attemptId: string, outcome: Outcome) =>
  run(t.db, (tx, fin) => settleAttempt(tx, fin, { attemptId, outcome }));
const clearanceOf = (
  operationId: string,
  attemptKey: string,
  binding = 'exec-1',
) =>
  run(t.db, (tx, fin) =>
    attemptClearance(tx, fin, { operationId, attemptKey, binding }),
  );
const replay = (
  operationId: string,
  attemptKey: string,
  amountMicrousd: bigint,
  execution = 'exec-1',
) =>
  run(t.db, (tx, fin) =>
    reserveAttempt(tx, fin, {
      operationId,
      execution,
      attemptKey,
      source: 'llm',
      provider: 'openrouter',
      item: 'model-a',
      amountMicrousd,
      expect: 'existing',
    }),
  );
const totalsOf = async (operationId: string) => {
  const op = must(await readOperation(t.db, { operationId }));
  return [op.reservedMicrousd, op.settledMicrousd, op.attempts.length];
};
const attemptKeyOf = async (operationId: string, attemptId: string) =>
  must(
    must(await readOperation(t.db, { operationId })).attempts.find(
      (a) => a.attemptId === attemptId,
    ),
  ).attemptKey;

test('USG-56 one exact attempt reads pending until settled, and clear once settled with no open flag', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await reserved(t.db, operationId, 100n, 'call-1');
  const key = await attemptKeyOf(operationId, attemptId);
  const pending = await clearanceOf(operationId, key);
  assert.equal(pending.status, 'pending');
  assert.equal('state' in pending && pending.state, 'reserved');
  assert.equal('amountMicrousd' in pending && pending.amountMicrousd, 100n);
  await run(t.db, (tx, fin) =>
    authorizeAttempt(tx, fin, { attemptId, execution: 'exec-1' }),
  );
  assert.equal((await clearanceOf(operationId, key)).status, 'pending');
  await settle(attemptId, {
    kind: 'charged',
    costUsd: '0.0001',
    effectId: effect(),
  });
  const clear = await clearanceOf(operationId, key);
  assert.equal(clear.status, 'clear');
  assert.equal('attemptId' in clear && clear.attemptId, attemptId);
  assert.equal('state' in clear && clear.state, 'settled');
  assert.equal('settlement' in clear && clear.settlement?.costMicrousd, 100n);
});

test('USG-56 a settled attempt with an open flag is flagged until the flag is acknowledged', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 100n);
  await settle(attemptId, {
    kind: 'charged',
    costUsd: '0.0002',
    effectId: effect(),
  });
  const key = await attemptKeyOf(operationId, attemptId);
  const flagged = await clearanceOf(operationId, key);
  assert.equal(flagged.status, 'flagged');
  assert.equal('state' in flagged && flagged.state, 'settled');
  await run(t.db, (tx, fin) =>
    acknowledgeFlag(tx, fin, {
      attemptId,
      flag: 'overrun',
      operatorId: 'operator',
      reason: 'checked',
    }),
  );
  assert.equal((await clearanceOf(operationId, key)).status, 'clear');
});

test('USG-56 an unknown outcome is flagged, not clear; a missing key or a different binding is absent', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 100n);
  await settle(attemptId, { kind: 'unknown' });
  const key = await attemptKeyOf(operationId, attemptId);
  assert.notEqual((await clearanceOf(operationId, key)).status, 'clear');
  assert.deepEqual(await clearanceOf(operationId, 'no-such-key'), {
    status: 'absent',
  });
  assert.deepEqual(await clearanceOf(operationId, key, 'other-exec'), {
    status: 'absent',
  });
  assert.deepEqual(await clearanceOf(randomUUID(), key), { status: 'absent' });
});

test('USG-56 it does not require a closed operation or current spending eligibility, and is not clearance', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await authorized(t.db, operationId, 100n);
  await settle(attemptId, {
    kind: 'charged',
    costUsd: '0.0001',
    effectId: effect(),
  });
  const key = await attemptKeyOf(operationId, attemptId);
  assert.equal((await clearanceOf(operationId, key)).status, 'clear');
  await run(t.db, (tx, fin) =>
    setAccountEnabled(tx, fin, { accountId, enabled: false }),
  );
  assert.equal((await clearanceOf(operationId, key)).status, 'clear');
  await t.admin.query(
    "update usage_operation set deadline = now() - interval '1 second' where id = $1",
    [operationId],
  );
  assert.equal((await clearanceOf(operationId, key)).status, 'clear');
  assert.deepEqual(await clearance(t.db, operationId), {
    status: 'blocked',
    reasons: ['operation_open'],
  });
});

test('USG-57 an expected-existing reservation returns the stored attempt and allocates nothing', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await reserved(t.db, operationId, 100n, 'call-1');
  const before = await totalsOf(operationId);
  assert.deepEqual(await replay(operationId, 'call-1', 100n), {
    status: 'existing',
    attemptId,
  });
  assert.deepEqual(await totalsOf(operationId), before);
});

test('USG-57 an expected-existing reservation refuses, with nothing allocated, when the attempt is missing, differs or is no longer reserved', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const attemptId = await reserved(t.db, operationId, 100n, 'call-1');
  const mismatch = { status: 'denied', reason: 'reservation_mismatch' };
  const before = await totalsOf(operationId);
  assert.deepEqual(await replay(operationId, 'call-1', 200n), mismatch);
  assert.deepEqual(
    await replay(operationId, 'call-1', 100n, 'exec-2'),
    mismatch,
  );
  assert.deepEqual(await replay(operationId, 'call-2', 100n), mismatch);
  assert.deepEqual(await replay(randomUUID(), 'call-1', 100n), mismatch);
  assert.deepEqual(await totalsOf(operationId), before);
  await run(t.db, (tx, fin) =>
    authorizeAttempt(tx, fin, { attemptId, execution: 'exec-1' }),
  );
  assert.deepEqual(await replay(operationId, 'call-1', 100n), mismatch);
  assert.deepEqual(await totalsOf(operationId), before);
});

const deliverable = (operationId: string) =>
  run(t.db, (tx, fin) => deliverability(tx, fin, { operationId }));
const close = (operationId: string) =>
  run(t.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );

/** `clearance` on the same operation, without the one reason that only an open operation has. */
const clearanceWhileOpen = async (operationId: string) => {
  const answer = await clearance(t.db, operationId);
  if (answer.status === 'clear') {
    return answer;
  }
  const reasons = answer.reasons.filter((r) => r !== 'operation_open');
  return reasons.length === 0
    ? { status: 'clear' as const }
    : { status: 'blocked' as const, reasons };
};

test('USG-58 an operation is deliverable while open and agrees with clearance for every attempt state, and is closed once closed', async () => {
  const { accountId } = await fundedAccount(t);
  const cases: [string, 'clear' | 'blocked', (id: string) => Promise<void>][] =
    [
      ['none', 'clear', () => Promise.resolve()],
      [
        'reserved',
        'blocked',
        async (id) => {
          await reserved(t.db, id, 100n, 'r');
        },
      ],
      [
        'authorized',
        'blocked',
        async (id) => {
          await authorized(t.db, id, 100n);
        },
      ],
      [
        'settled',
        'clear',
        async (id) => {
          await settle(await authorized(t.db, id, 100n), {
            kind: 'charged',
            costUsd: '0.0001',
            effectId: effect(),
          });
        },
      ],
      [
        'released',
        'clear',
        async (id) => {
          const attemptId = await reserved(t.db, id, 100n, 'r');
          await run(t.db, (tx, fin) =>
            releaseAttempt(tx, fin, { attemptId, execution: 'exec-1' }),
          );
        },
      ],
      [
        'overrun',
        'blocked',
        async (id) => {
          await settle(await authorized(t.db, id, 100n), {
            kind: 'charged',
            costUsd: '0.0002',
            effectId: effect(),
          });
        },
      ],
    ];
  for (const [name, status, arrange] of cases) {
    const operationId = await openBound(t.db, accountId, {
      cap: 1_000n,
      maxAttempts: 3,
    });
    await arrange(operationId);
    const open = await deliverable(operationId);
    assert.equal(open.status, status, `${name} while open`);
    assert.deepEqual(open, await clearanceWhileOpen(operationId), name);
    await close(operationId);
    assert.deepEqual(
      await deliverable(operationId),
      { status: 'closed' },
      `${name} once closed`,
    );
  }
});

test('USG-58 an unacknowledged flag blocks and an acknowledged one does not; a missing operation is absent', async () => {
  const { accountId } = await fundedAccount(t);
  const operationId = await openBound(t.db, accountId, { cap: 1_000n });
  const sent = await authorized(t.db, operationId, 100n);
  await settle(sent, {
    kind: 'charged',
    costUsd: '0.0002',
    effectId: effect(),
  });
  assert.deepEqual(await deliverable(operationId), {
    status: 'blocked',
    reasons: ['flag_unresolved'],
  });
  await run(t.db, (tx, fin) =>
    acknowledgeFlag(tx, fin, {
      attemptId: sent,
      flag: 'overrun',
      operatorId: 'op',
      reason: 'checked',
    }),
  );
  assert.deepEqual(await deliverable(operationId), { status: 'clear' });
  assert.deepEqual(await deliverable(randomUUID()), { status: 'absent' });
});
