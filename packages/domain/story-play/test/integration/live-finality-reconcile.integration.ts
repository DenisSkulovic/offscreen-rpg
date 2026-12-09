// LIVE-FINALITY-01 T04: operator reconcile on disposable PostgreSQL after held live dispatch.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { generateStep } from '../../src/writing/steps/generate-step.js';
import {
  executePreparedReconcile,
  loadReconcileTargetByProviderEffect,
  prepareReconcileHeldGeneration,
} from '@offscreen/usage/reconcile-held-generation';
import {
  closeOperation,
  financeTransaction,
} from '@offscreen/usage/composition';
import {
  canonicalDigest,
  operationOf,
  type Harness,
} from './launch-admission.harness.js';
import { createLiveActivateHarness } from './live-activate.harness.js';
import {
  closeLaunched,
  generationId,
  heldGenerateStep,
  qualifiedMetadata,
  qualifiedSupplier,
  createTestInvoker,
  stepContext,
  stepRequest,
} from './live-finality-helpers.js';

test('operator reconcile settles a held live attempt once and replays safely', async (t) => {
  const h = await createLiveActivateHarness();
  t.after(async () => h.close());
  const id = generationId();
  const lane = await heldGenerateStep(h, id);
  const target = await loadReconcileTargetByProviderEffect(h.operatorDb, id);
  assert.ok(target);
  assert.ok(
    target!.attemptState === 'dispatch_committed' ||
      target!.attemptState === 'uncertain',
    target!.attemptState,
  );

  const commandId = randomUUID();
  const prepared = await prepareReconcileHeldGeneration(h.operatorDb, {
    supplier: qualifiedSupplier(id),
    target: target!,
    operatorId: h.operatorId,
    reason: 'live-finality qualification reconcile',
    commandId,
  });

  const applied = await executePreparedReconcile(h.operatorDb, prepared);
  assert.equal(applied.status, 'applied');

  const [attempt] = await h.rows<{ state: string; actual: string | null }>(
    `select state, actual_usd::text as actual from usage_attempt where id = $1`,
    [target!.attemptId],
  );
  assert.equal(attempt!.state, 'settled');
  assert.equal(attempt!.actual, '0.00046365');

  const replay = await executePreparedReconcile(h.operatorDb, prepared);
  assert.equal(replay.status, 'sameCommand');

  const finals = await h.rows<{ n: number }>(
    `select count(*)::int as n from usage_observation
      where attempt_id = $1 and kind = 'final_charge'`,
    [target!.attemptId],
  );
  assert.equal(finals[0]!.n, 1);
  await closeLaunched(h, lane.attemptId);
});

test('forged supplier generation id is rejected before operator mutation', async (t) => {
  const h = await createLiveActivateHarness();
  t.after(async () => h.close());
  const id = generationId();
  const lane = await heldGenerateStep(h, id);
  const target = await loadReconcileTargetByProviderEffect(h.operatorDb, id);
  assert.ok(target);
  await assert.rejects(
    () =>
      prepareReconcileHeldGeneration(h.operatorDb, {
        supplier: qualifiedSupplier(`forged-${id}`),
        target: target!,
        operatorId: h.operatorId,
        reason: 'must not apply',
      }),
    /does not match attempt provider effect/,
  );
  await closeLaunched(h, lane.attemptId);
});

/** Closes the attempt's operation with a fixed reason: the first call closes, a repeat is the same close. */
async function closeOperationOf(h: Harness, attemptId: string) {
  const op = await operationOf(h, attemptId);
  const result = await financeTransaction(h.db, (tx, fin) =>
    closeOperation(
      tx,
      fin,
      {
        executionInvocationId: op.execution_binding.executionInvocationId,
        expectedBindingDigest: canonicalDigest(op.execution_binding),
      },
      op.id,
      'historical close',
    ),
  );
  assert.equal(result.status, 'committed', JSON.stringify(result));
  return (result as { value: { status: string } }).value.status;
}

test('a historical mission-bound expense gets no second dispatch, keeps an unproven liability, then settles on authenticated evidence', async (t) => {
  const h = await createLiveActivateHarness();
  t.after(async () => h.close());
  const id = generationId();
  const lane = await heldGenerateStep(h, id);
  await h.markMissionBound(lane.attemptId);
  const attemptCount = async () =>
    (
      await h.rows<{ n: number }>(
        `select count(*)::int as n from usage_attempt where operation_id = $1`,
        [lane.operationId],
      )
    )[0]!.n;
  assert.equal(await attemptCount(), 1);

  // A second step cannot reserve or dispatch under the retired permission.
  const second = generationId();
  const secondStep = await generateStep(
    stepContext(
      h,
      lane,
      async () => qualifiedMetadata(second),
      await createTestInvoker(second),
    ),
    stepRequest(lane, 'second'),
  ).then(
    (outcome) => outcome,
    (error: unknown) => ({ kind: 'threw', error }),
  );
  assert.deepEqual(secondStep, {
    kind: 'refused',
    code: 'live_permission_retired',
  });
  assert.equal(await attemptCount(), 1);

  // Unauthenticated evidence cannot clear the liability.
  const target = await loadReconcileTargetByProviderEffect(h.operatorDb, id);
  assert.ok(target);
  await assert.rejects(
    () =>
      prepareReconcileHeldGeneration(h.operatorDb, {
        supplier: qualifiedSupplier(`forged-${id}`),
        target: target!,
        operatorId: h.operatorId,
        reason: 'must not apply',
      }),
    /does not match attempt provider effect/,
  );
  const unresolved = await h.rows<{ state: string; finals: number }>(
    `select a.state, (select count(*)::int from usage_observation o
                       where o.attempt_id = a.id and o.kind = 'final_charge') as finals
       from usage_attempt a where a.id = $1`,
    [target!.attemptId],
  );
  assert.ok(['dispatch_committed', 'uncertain'].includes(unresolved[0]!.state));
  assert.equal(unresolved[0]!.finals, 0);

  // Authenticated late evidence settles it once; the command replays.
  const prepared = await prepareReconcileHeldGeneration(h.operatorDb, {
    supplier: qualifiedSupplier(id),
    target: target!,
    operatorId: h.operatorId,
    reason: 'historical settlement',
    commandId: randomUUID(),
  });
  assert.equal(
    (await executePreparedReconcile(h.operatorDb, prepared)).status,
    'applied',
  );
  assert.equal(
    (await executePreparedReconcile(h.operatorDb, prepared)).status,
    'sameCommand',
  );
  const settled = await h.rows<{ state: string; finals: number }>(
    `select a.state, (select count(*)::int from usage_observation o
                       where o.attempt_id = a.id and o.kind = 'final_charge') as finals
       from usage_attempt a where a.id = $1`,
    [target!.attemptId],
  );
  assert.deepEqual(settled[0], { state: 'settled', finals: 1 });

  // Closing is idempotent.
  assert.equal(
    await closeOperationOf(h as unknown as Harness, lane.attemptId),
    'closed',
  );
  assert.equal(
    await closeOperationOf(h as unknown as Harness, lane.attemptId),
    'sameClose',
  );
});
