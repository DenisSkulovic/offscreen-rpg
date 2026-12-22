import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import { acknowledgeFlag } from '../../src/account-administration.js';
import {
  attemptClearance,
  deliverability,
  readOperation,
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
const attemptKeyOf = async (operationId: string, attemptId: string) =>
  must(
    must(await readOperation(t.db, { operationId })).attempts.find(
      (a) => a.attemptId === attemptId,
    ),
  ).attemptKey;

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

const deliverable = (operationId: string) =>
  run(t.db, (tx, fin) => deliverability(tx, fin, { operationId }));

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
