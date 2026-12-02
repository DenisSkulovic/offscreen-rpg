// D06 E1 native recovery scenarios (16 T02; QUALIFICATION D6-A7; CONSTRUCTION 5.2 / 5.2.2 / 5.3).
// Maintained scenario module for the NATIVE recovery suite: `run(ctx)` is invoked by the fixed native suite on an
// admitted native composition (actual relay/reconciler, actual SDK transport, actual Worker generations). It connects
// to nothing on import and never reads ctx.sqlRoute / ctx.sqlActivity. Every remote interruption goes through
// ctx.interruptOwnedRun (exact owned Run inventory); terminal evidence comes only from ctx.awaitExactTerminal, never
// from a local Worker stop. The injected observation step is SIMULATED observation unavailability only: no claim of
// actual server history loss, retention expiry or physical transport failure. No scenario starts a second Run.
import { setTimeout } from 'node:timers';
import { isDeepStrictEqual } from 'node:util';
import { sql } from 'drizzle-orm';
import { admitOps, fixtureRows } from './sql-custody.mjs';

export const SCENARIO_ID = 'native-recovery';
export const scenarioMetadata = Object.freeze({
  id: SCENARIO_ID,
  suite: 'recovery',
  assertions: Object.freeze(['D6-A7']),
});

const RELAY_WINDOW_MS = 90_000;
const RELAY_PAUSE_MS = 500;
const POLL_BOUND = 60;
const POLL_MS = 500;
const DRIVE_MS = 250;
const DRIVE_WINDOW_MS = 7_000; // inside the 8s Activity barrier; never extended
const SETTLE_BOUND = 90; // post-release reconcile iterations (bounded, no forced selection)
const BUDGET_MS = 5000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function execRow(ctx, op) {
  const rows = (await ctx.inspect(op.operationId)).story_execution;
  ctx.check('one execution row', rows.length === 1);
  return rows[0];
}
async function ownerPhase(ctx, op) {
  const rows = (await ctx.inspect(op.operationId)).fixture_operation;
  ctx.check('one owner row', rows.length === 1);
  return rows[0].phase;
}
async function sceneRows(ctx, op) {
  return fixtureRows(
    ctx,
    sql`SELECT scene_id, sequence, result_sha FROM fixture_scene WHERE operation_id = ${op.operationId} ORDER BY sequence`,
  );
}
async function headSequence(ctx, op) {
  const rows = await fixtureRows(
    ctx,
    sql`SELECT head_sequence FROM fixture_campaign WHERE campaign_id = ${op.campaignId}`,
  );
  return rows[0]?.head_sequence ?? null;
}
async function counts(ctx, op) {
  const all = await ctx.inspect(op.operationId);
  return {
    invocations: all.story_execution_invocation.length,
    deliveries: all.story_execution_delivery.length,
    delivery: all.story_execution_delivery.map((d) => ({
      id: d.delivery_id,
      result: d.result_sha,
    })),
  };
}
/** Detached comparison state: no new effect, receipt or Run may appear across a step. */
async function custodyState(ctx, op) {
  const row = await execRow(ctx, op);
  return {
    runId: row.run_id,
    startCount: row.start_count,
    counts: await counts(ctx, op),
    scenes: await sceneRows(ctx, op),
    head: await headSequence(ctx, op),
  };
}
async function relayUntil(ctx, label, probe) {
  // Real elapsed time and bounded polling: an idle relay (notice not yet eligible, lease not yet released) is waited
  // for, never counted as an attempt.
  const end = Date.now() + RELAY_WINDOW_MS;
  for (;;) {
    ctx.signal?.throwIfAborted?.();
    const outcome = await ctx.relayOnce();
    const value = await probe();
    if (value) return value;
    if (Date.now() >= end)
      throw new Error(`scenario check failed: ${label} (relay window)`);
    if (outcome === 'idle' || outcome === 'deferred')
      await sleep(RELAY_PAUSE_MS);
  }
}
async function until(ctx, label, probe) {
  for (let i = 0; i < POLL_BOUND; i += 1) {
    ctx.signal?.throwIfAborted?.();
    const value = await probe();
    if (value) return value;
    await sleep(POLL_MS);
  }
  throw new Error(`scenario check failed: ${label} (poll bound)`);
}
/** Actual reconciler iterations (never relay/start) until the probe holds; bounded by a wall window. */
async function reconcileUntil(ctx, label, probe, windowMs) {
  const end = Date.now() + windowMs;
  const outcomes = [];
  for (;;) {
    ctx.signal?.throwIfAborted?.();
    outcomes.push(await ctx.reconcileOnce());
    const value = await probe();
    if (value) return { value, outcomes };
    if (Date.now() >= end)
      throw new Error(`scenario check failed: ${label} (window)`);
    await sleep(DRIVE_MS);
  }
}

/** Real negative -> real reservation -> consumed actual submit (one start). */
async function reserveAndSubmit(ctx, op) {
  const dispatch = ctx.custody.dispatch;
  const found = await ctx.transport.discover(op.snapshot, BUDGET_MS);
  const absent = await ctx.withOperation(
    op.operationId,
    'recordObservation',
    () => dispatch.recordObservation(found),
  );
  ctx.check('issued negative', absent.kind === 'negative');
  const reservation = await ctx.withOperation(
    op.operationId,
    'reserveStart',
    () => dispatch.reserveStart(absent.negative, op.notice),
  );
  ctx.check('reserved', reservation.kind === 'reserved');
  const snap = reservation.permit.snapshot;
  const sent = await reservation.permit.consume((s, b) =>
    ctx.transport.submit(s, b),
  );
  ctx.check('send observed', sent.kind === 'observed');
  ctx.check(
    'actual positive candidate',
    sent.observation.evidence.kind === 'positive' &&
      typeof sent.observation.evidence.candidateRunId === 'string',
  );
  return {
    workflowId: snap.route[2],
    runId: sent.observation.evidence.candidateRunId,
  };
}

const attempt = (target, activity, type, n) => ({
  workflowId: target.workflowId,
  runId: target.runId,
  activityId: `fixture.${activity}.v1`,
  activityType: type,
  attempt: n,
});

/** Bound owned Run whose chosen Activity attempt is held before the real Activity (outside SQL). */
async function startHeld(ctx, activity, type) {
  const [op] = await admitOps(ctx, 1);
  const target = await reserveAndSubmit(ctx, op);
  // Armed before binding (the gate refuses until bind), so the edge cannot be missed.
  const barrier = ctx.controller.arm({
    edge: 'before-activity',
    operationId: op.operationId,
    action: 'pause',
    ...attempt(target, activity, type, 1),
  });
  await relayUntil(
    ctx,
    'Run binds',
    async () => (await execRow(ctx, op)).run_id !== null,
  );
  await barrier.arrived;
  const row = await execRow(ctx, op);
  ctx.check('bound the submitted Run', row.run_id === target.runId);
  ctx.check('exactly one physical start', row.start_count === 1);
  return { op, target, barrier };
}

// ---- scenarios ---------------------------------------------------------------------------------------

/** A7: committed Activity response lost; controlled Worker replacement; same Run, one effect, one receipt. */
async function sameRunReplacement(ctx) {
  const [op] = await admitOps(ctx, 1);
  const target = await reserveAndSubmit(ctx, op);
  const lost = ctx.controller.arm({
    edge: 'after-activity',
    operationId: op.operationId,
    action: 'suppress-ack',
    ...attempt(target, 'publish', 'publish', 1),
  });
  await relayUntil(
    ctx,
    'Run binds',
    async () => (await execRow(ctx, op)).run_id !== null,
  );
  await lost.arrived; // actual attempt 1 committed its scene; the response was suppressed
  const committed = await sceneRows(ctx, op);
  ctx.check('attempt 1 committed exactly one scene', committed.length === 1);
  await ctx.replaceWorker(); // old generation settled and awaited before the replacement starts
  const mid = await execRow(ctx, op);
  ctx.check(
    'negative: local Worker stop is not a remote terminal',
    mid.terminal_seen_at === null && mid.phase !== 'held',
  );
  const status = await ctx.awaitExactTerminal(target.workflowId, target.runId);
  ctx.check('same Run completed after replacement', status === 'completed');
  const row = await execRow(ctx, op);
  ctx.check('same bound Run', row.run_id === target.runId);
  ctx.check('no second start', row.start_count === 1);
  ctx.check(
    'physical retry left one effect',
    isDeepStrictEqual(await sceneRows(ctx, op), committed),
  );
  ctx.check('one head advance', (await headSequence(ctx, op)) === 1);
  ctx.check('one receipt', (await counts(ctx, op)).deliveries === 1);
  ctx.check(
    'owner publication present',
    (await ownerPhase(ctx, op)) === 'published',
  );
  ctx.controller.assertConsumed();
}

/** A7: Run interrupted before any final envelope: actual terminal history, then hold; no new effect/Run. */
async function incompleteEnvelopeHolds(ctx) {
  const { op, target, barrier } = await startHeld(ctx, 'prepare', 'prepare');
  try {
    const before = await custodyState(ctx, op);
    ctx.check('no saved result yet', before.counts.deliveries === 0);
    const status = await ctx.interruptOwnedRun(
      target.workflowId,
      target.runId,
      'cancel',
    );
    ctx.check('actual terminal history, not running', status !== 'completed');
    const { outcomes } = await reconcileUntil(
      ctx,
      'incomplete hold',
      async () => {
        const row = await execRow(ctx, op);
        return row.phase === 'held' || row.phase === 'uncertain' ? row : null;
      },
      DRIVE_WINDOW_MS,
    );
    ctx.check(
      'no publication action on incomplete envelope',
      !outcomes.includes('published') && !outcomes.includes('finished'),
    );
    const row = await execRow(ctx, op);
    ctx.check('hold owned by observed native terminal', row.phase === 'held');
    ctx.check('no publication window', row.pub_until === null);
    ctx.check('no new start or Run', row.start_count === 1);
    ctx.check('same Run retained', row.run_id === target.runId);
    ctx.check(
      'no scene, effect or receipt',
      (await sceneRows(ctx, op)).length === 0,
    );
    ctx.check(
      'no result created by hold',
      (await counts(ctx, op)).deliveries === 0,
    );
  } finally {
    barrier.release();
  }
  ctx.controller.assertConsumed();
}

/** A7: complete envelope + actual terminal: reconciler publication-only recovery, nothing new. */
async function completeEnvelopePublicationOnly(ctx) {
  const { op, target, barrier } = await startHeld(ctx, 'publish', 'publish');
  let saved;
  try {
    saved = await custodyState(ctx, op);
    ctx.check(
      'complete saved result held before publish',
      saved.counts.deliveries === 1,
    );
    ctx.check('nothing published yet', saved.scenes.length === 0);
    const status = await ctx.interruptOwnedRun(
      target.workflowId,
      target.runId,
      'terminate',
    );
    ctx.check('actual terminal history, not completed', status !== 'completed');
    const { outcomes } = await reconcileUntil(
      ctx,
      'publication-only recovery',
      async () => (await ownerPhase(ctx, op)) === 'published',
      DRIVE_WINDOW_MS,
    );
    ctx.check(
      'actual reconciler selected publication',
      outcomes.includes('published'),
    );
  } finally {
    barrier.release(); // bounded native publish attempt released only after recovery
  }
  const done = await custodyState(ctx, op);
  ctx.check(
    'same saved result',
    isDeepStrictEqual(done.counts.delivery, saved.counts.delivery),
  );
  ctx.check(
    'no new start or Run',
    done.startCount === 1 && done.runId === target.runId,
  );
  ctx.check(
    'no new invocation effect',
    done.counts.invocations === saved.counts.invocations,
  );
  await sleep(POLL_MS); // released attempt settles idempotently on the owning publication
  const settled = await custodyState(ctx, op);
  ctx.check(
    'exactly one scene and receipt after release',
    settled.scenes.length === 1 && settled.counts.deliveries === 1,
  );
  ctx.check('one head advance', settled.head === 1);
  ctx.controller.assertConsumed();
}

/** 5.2.2: exact armed V+1 observe-bound-unavailable edge through the real reconciler; no new effect/start. */
async function injectedObservationUnavailable(ctx) {
  const { op, target, barrier } = await startHeld(ctx, 'publish', 'publish');
  try {
    // Only relay and the actual Worker ran since binding: the bound due_at is untouched, result saved.
    const saved = await custodyState(ctx, op);
    ctx.check(
      'complete saved result held before publish',
      saved.counts.deliveries === 1,
    );
    const due = await until(ctx, 'bound row due', async () => {
      const r = await execRow(ctx, op);
      return r.due_at !== null && new Date(r.due_at).getTime() <= Date.now()
        ? r
        : null;
    });
    ctx.check('no observation yet', due.observe_count === 0);
    ctx.check('no publication window yet', due.pub_until === null);
    ctx.check('not terminal', due.terminal_seen_at === null);
    const version = due.version; // V, read immediately before the next serial iteration
    const edge = ctx.controller.arm({
      edge: 'observe-bound-unavailable',
      operationId: op.operationId,
      workflowId: target.workflowId,
      runId: target.runId,
      snapshotVersion: version + 1, // nextDue increments the version once
      action: 'substitute-unavailable',
    });
    let consumed = false;
    void edge.arrived.then(() => {
      consumed = true;
    });
    const outcome = await ctx.reconcileOnce();
    await sleep(0);
    ctx.check('exact V+1 edge consumed by the target iteration', consumed);
    ctx.check(
      'actual iteration applied the observation',
      outcome === 'observed',
    );
    const after = await execRow(ctx, op);
    ctx.check('one observation counted', after.observe_count === 1);
    ctx.check('version incremented once', after.version === version + 1);
    ctx.check(
      'no publication window from one unavailable step',
      after.pub_until === null,
    );
    ctx.check(
      'no new start or Run',
      after.start_count === 1 && after.run_id === target.runId,
    );
    const state = await custodyState(ctx, op);
    ctx.check(
      'saved result unchanged',
      isDeepStrictEqual(state.counts, saved.counts),
    );
    ctx.check('no new scene', state.scenes.length === 0);
  } finally {
    barrier.release(); // bounded native attempt proceeds; never extended
  }
  // Independent real evidence: the actual Run's own terminal, not the simulated observation.
  const status = await ctx.awaitExactTerminal(target.workflowId, target.runId);
  ctx.check('actual Run terminal from native history', status === 'completed');
  let settled = null;
  for (let i = 0; i < SETTLE_BOUND && settled === null; i += 1) {
    ctx.signal?.throwIfAborted?.();
    await ctx.reconcileOnce();
    const row = await execRow(ctx, op);
    if (row.due_at === null) settled = row;
    else await sleep(POLL_MS);
  }
  ctx.check(
    'reconciler settled the row without forced selection',
    settled !== null,
  );
  ctx.check(
    'no new start or Run',
    settled.start_count === 1 && settled.run_id === target.runId,
  );
  const fin = await custodyState(ctx, op);
  ctx.check(
    'one scene, one receipt, no new effect',
    fin.scenes.length === 1 && fin.counts.deliveries === 1,
  );
  ctx.check(
    'owner publication present',
    (await ownerPhase(ctx, op)) === 'published',
  );
  ctx.controller.assertConsumed();
}

const SCENARIOS = Object.freeze([
  ['same-run-replacement', sameRunReplacement],
  ['incomplete-envelope-holds', incompleteEnvelopeHolds],
  ['complete-envelope-publication-only', completeEnvelopePublicationOnly],
  ['injected-observation-unavailable', injectedObservationUnavailable],
]);

export async function run(ctx) {
  ctx.check('native recovery suite', ctx.suite === 'recovery');
  ctx.check(
    'sql-only route absent',
    ctx.sqlRoute === null && ctx.sqlActivity === null,
  );
  ctx.check(
    'actual native members present',
    typeof ctx.relayOnce === 'function' &&
      typeof ctx.reconcileOnce === 'function' &&
      typeof ctx.replaceWorker === 'function' &&
      typeof ctx.interruptOwnedRun === 'function' &&
      ctx.transport !== null,
  );
  for (const [name, scenario] of SCENARIOS) {
    ctx.signal?.throwIfAborted?.();
    await scenario(ctx);
    ctx.check(`${name} complete`, true);
  }
  ctx.controller.assertConsumed();
}
