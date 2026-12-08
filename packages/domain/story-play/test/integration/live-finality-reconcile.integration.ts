// LIVE-FINALITY-01 T04: operator reconcile on disposable PostgreSQL after held live dispatch.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  assertReconcileAllowed,
  executePreparedReconcile,
  loadReconcileTargetByProviderEffect,
  prepareReconcileHeldGeneration,
} from '@offscreen/usage/reconcile-held-generation';
import { createLiveActivateHarness } from './live-activate.harness.js';
import {
  closeLaunched,
  generationId,
  heldGenerateStep,
  qualifiedSupplier,
} from './live-finality-helpers.js';

test('operator reconcile settles a held live attempt once and replays safely', async (t) => {
  const h = await createLiveActivateHarness();
  t.after(async () => h.close());
  const id = generationId();
  assertReconcileAllowed(id, true);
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