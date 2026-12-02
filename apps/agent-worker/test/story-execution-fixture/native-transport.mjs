// D06 E1 native transport and historical-provenance scenarios (16 T01; QUALIFICATION D6-A6 H02/H03/H06/H08).
// Maintained scenario module for the NATIVE suites: `run(ctx)` is invoked by the fixed native suite on an admitted
// native composition (actual relay/reconciler, actual SDK transport, actual Worker generations). It connects to
// nothing on import and never reads ctx.sqlRoute / ctx.sqlActivity (null on native suites). One-field provenance
// isolation (the eight crossings) is SQL-tier evidence only: see the 15 T03 SQL discriminator receipt, referenced
// at qualification tier, NOT claimed here as executed proof. Native tier asserts only genuine SDK-derived contexts.
import { setTimeout } from 'node:timers';
import { isDeepStrictEqual } from 'node:util';
import { sql } from 'drizzle-orm';
import { admitOps, fixtureRows } from './sql-custody.mjs';
import { buildAndVerifyProofBundle } from './native-proof-bundle.mjs';

export const SCENARIO_ID = 'native-transport';
export const scenarioMetadata = Object.freeze({
  id: SCENARIO_ID,
  suite: 'native',
  assertions: Object.freeze(['D6-A6']),
});

const RELAY_WINDOW_MS = 90_000;
const RELAY_PAUSE_MS = 500;
const POLL_BOUND = 60;
const POLL_MS = 500;
const NORMAL_TYPE = 'storyExecutionFixtureV1';
const WRONG_TYPE = 'storyExecutionFixtureWrongTypeV1';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function execRow(ctx, op) {
  const rows = (await ctx.inspect(op.operationId)).story_execution;
  ctx.check('one execution row', rows.length === 1);
  return rows[0];
}
async function effectCount(ctx, op) {
  const all = await ctx.inspect(op.operationId);
  return (
    all.story_execution_invocation.length + all.story_execution_delivery.length
  );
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
async function until(ctx, label, probe) {
  for (let i = 0; i < POLL_BOUND; i += 1) {
    ctx.signal?.throwIfAborted?.();
    const value = await probe();
    if (value) return value;
    await sleep(POLL_MS);
  }
  throw new Error(`scenario check failed: ${label} (poll bound)`);
}
/** Actual relay iterations until the probe holds; bounded, never a retry loop around a start. */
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
function budgetOf() {
  return 5000;
}

/** Real negative -> real reservation -> consumed actual submit through ctx.transport (the wrapped one). */
async function reserveAndSubmit(ctx, op, { armLost }) {
  const dispatch = ctx.custody.dispatch;
  const found = await ctx.transport.discover(op.snapshot, budgetOf());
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
  const lost = armLost
    ? ctx.controller.arm({
        edge: 'after-accepted-start',
        operationId: op.operationId,
        reservationId: snap.reservationId,
        workflowId: snap.route[2],
        action: 'suppress-ack',
      })
    : null;
  const sent = await reservation.permit.consume((s, b) =>
    ctx.transport.submit(s, b),
  );
  ctx.check('send observed', sent.kind === 'observed');
  if (lost !== null) await lost.arrived;
  return { snap, observation: sent.observation };
}

/**
 * The physical stream counter is SUITE-OWNED: it subscribed before any client connection and was calibrated against
 * an actual DescribeNamespace during suite setup. A scenario only opens a fresh window, and only after every observed
 * stream has actually closed.
 */
async function openCounter(ctx) {
  const counter = ctx.counter;
  ctx.check(
    'suite-owned transport counter',
    counter !== null && counter !== undefined,
  );
  await counter.settledReset();
  return counter;
}

// ---- scenarios ---------------------------------------------------------------------------------------

/** H02 zero-reservation: an actually matching direct unreserved Run is parked; no binding, no effects. */
async function directUnreservedPark(ctx) {
  const [op] = await admitOps(ctx, 1);
  const counter = await openCounter(ctx);
  try {
    const before = await execRow(ctx, op);
    ctx.check('unreserved before direct start', before.start_count === 0);
    const run = await ctx.startDirectTestRun({ snapshot: op.snapshot });
    counter.expectStarts(1, 'direct unreserved start');
    const result = await ctx.relayOnce();
    ctx.check('relay settled', typeof result === 'string');
    const after = await execRow(ctx, op);
    ctx.check('no reservation recorded', after.start_count === 0);
    ctx.check('no Run bound', after.run_id === null);
    ctx.check('no effects', (await effectCount(ctx, op)) === 0);
    ctx.check('no scene', (await sceneRows(ctx, op)).length === 0);
    counter.expectStarts(1, 'no additional start after relay');
    await ctx.interruptOwnedRun(run.workflowId, run.runId, 'terminate');
    // Positive control: a genuinely reserved start for a fresh operation binds exactly one actual Run.
    await counter.settledReset();
    const [ok] = await admitOps(ctx, 1, null, { relayOnly: true });
    const bound = await relayUntil(ctx, 'control binds', async () => {
      const row = await execRow(ctx, ok);
      return row.run_id !== null ? row : null;
    });
    ctx.check('control: one reservation', bound.start_count === 1);
    counter.expectStarts(1, 'control one physical start');
  } finally {
    // The suite owns the subscription: nothing is unsubscribed here, so a scenario cannot hide an open stream.
    ctx.check('no stream left open', counter.snapshot().open === 0);
  }
}

/** H02 reserved: actual accepted start whose ACK is lost; fresh reconciliation without another start. */
async function reservedLostAck(ctx) {
  const [op] = await admitOps(ctx, 1);
  const counter = await openCounter(ctx);
  try {
    const { observation } = await reserveAndSubmit(ctx, op, { armLost: true });
    ctx.check(
      'accepted ACK lost, not synthetic',
      observation.evidence.kind === 'unavailable',
    );
    counter.expectStarts(1, 'one physical start for lost ACK');
    const mid = await execRow(ctx, op);
    ctx.check('one durable reservation', mid.start_count === 1);
    ctx.check('no Run bound before reconciliation', mid.run_id === null);
    const bound = await relayUntil(ctx, 'reconcile binds', async () => {
      const row = await execRow(ctx, op);
      return row.run_id !== null ? row : null;
    });
    ctx.check('no second start', bound.start_count === 1);
    counter.expectStarts(
      1,
      'no additional physical start under reconciliation',
    );
    ctx.controller.assertConsumed();
  } finally {
    // The suite owns the subscription: nothing is unsubscribed here, so a scenario cannot hide an open stream.
    ctx.check('no stream left open', counter.snapshot().open === 0);
  }
}

async function resultRefOf(ctx, op) {
  const all = await ctx.inspect(op.operationId);
  const e = all.story_execution[0];
  const d = all.story_execution_delivery[0];
  const ref = {
    operationId: op.operationId,
    missionId: op.missionId,
    prepareSha: e?.prepare_sha,
    deliveryId: d?.delivery_id,
    deliverySha: d?.delivery_sha,
    bodySha: d?.body_sha,
    sealSha: d?.seal_sha,
    resultSha: d?.result_sha,
  };
  ctx.check(
    'result reference complete',
    Object.values(ref).every((v) => typeof v === 'string'),
  );
  return ref;
}

/** H03/H06/H08: actual A replay after a later head within A's bounds; then actual wrong B under proof profile. */
async function historicalProvenance(ctx) {
  const [a] = await admitOps(ctx, 1);
  const started = await reserveAndSubmit(ctx, a, { armLost: false });
  const candidate = started.observation.evidence.candidateRunId;
  const workflowId = started.snap.route[2];
  const attempt = (n) => ({
    workflowId,
    runId: candidate,
    activityId: 'fixture.publish.v1',
    activityType: 'publish',
    attempt: n,
  });
  // Armed before binding: the gate refuses until bind, so neither edge can be missed.
  const lost = ctx.controller.arm({
    edge: 'after-activity',
    operationId: a.operationId,
    action: 'suppress-ack',
    ...attempt(1),
  });
  const barrier = ctx.controller.arm({
    edge: 'before-activity',
    operationId: a.operationId,
    action: 'pause',
    ...attempt(2),
  });
  await relayUntil(
    ctx,
    'A binds',
    async () => (await execRow(ctx, a)).run_id !== null,
  );
  await lost.arrived; // actual attempt1 committed the scene, response suppressed
  const scenes = await sceneRows(ctx, a);
  ctx.check('A scene committed after attempt1', scenes.length === 1);
  await barrier.arrived; // actual attempt2 held; its native deadlines keep running (no extension)
  const [d] = await admitOps(
    ctx,
    1,
    {
      ownerId: a.ownerId,
      campaignId: a.campaignId,
      viewId: a.viewId,
      decision: { seq: 1, base: a.sceneId },
    },
    { relayOnly: true },
  );
  await relayUntil(
    ctx,
    'continuation binds',
    async () => (await execRow(ctx, d)).run_id !== null,
  );
  await until(
    ctx,
    'later head published',
    async () => (await headSequence(ctx, a)) === 2,
  );
  barrier.release(); // within A's existing retry window; never reset, restart or extend
  await until(ctx, 'A terminal published', async () => {
    const s = await ctx.awaitExactTerminal(workflowId, candidate);
    return s === 'completed';
  });
  const aScenes = await sceneRows(ctx, a);
  ctx.check('A replay left one scene', isDeepStrictEqual(aScenes, scenes));
  ctx.check('head stays at later scene', (await headSequence(ctx, a)) === 2);
  ctx.controller.assertConsumed();

  // Separate proof-only generation: actual B contexts (distinct Workflow/Run) with the valid saved R.
  const refA = await resultRefOf(ctx, a);
  const { repoRoot, sourceSha } = ctx;
  ctx.check(
    'exact source identity supplied',
    typeof repoRoot === 'string' && typeof sourceSha === 'string',
  );
  const verified = await buildAndVerifyProofBundle({ repoRoot, sourceSha });
  await ctx.stopProofGeneration(); // normal generation settled before the proof generation starts
  await ctx.startProofGeneration(verified);
  const base = await snapshotState(ctx, a);
  for (const [workflowType, activityCoordinate] of [
    [NORMAL_TYPE, 'exact'],
    [WRONG_TYPE, 'exact'],
    [NORMAL_TYPE, 'wrong-id'],
  ]) {
    const b = await ctx.startProofRun({
      result: refA,
      workflowType,
      activityCoordinate,
    });
    ctx.check(
      'B is a distinct native identity',
      b.workflowId !== workflowId && b.runId !== candidate,
    );
    const status = await ctx.awaitExactTerminal(b.workflowId, b.runId);
    ctx.check(
      `B ${workflowType}/${activityCoordinate} refused`,
      status === 'failed',
    );
    ctx.check(
      'no success, scene or version mutation',
      isDeepStrictEqual(await snapshotState(ctx, a), base),
    );
  }
  await ctx.stopProofGeneration();
  await ctx.replaceWorker(); // normal generation restored for the remaining suite
}

async function snapshotState(ctx, op) {
  const all = await ctx.inspect(op.operationId);
  return {
    owner: all.fixture_operation,
    exec: all.story_execution,
    scenes: await sceneRows(ctx, op),
    head: await headSequence(ctx, op),
  };
}

const SCENARIOS = Object.freeze([
  ['direct-unreserved-park', directUnreservedPark],
  ['reserved-lost-ack', reservedLostAck],
  ['historical-provenance', historicalProvenance],
]);

export async function run(ctx) {
  ctx.check('native suite', ctx.suite !== 'sql');
  ctx.check(
    'sql-only route absent',
    ctx.sqlRoute === null && ctx.sqlActivity === null,
  );
  ctx.check(
    'actual native members present',
    typeof ctx.relayOnce === 'function' &&
      typeof ctx.startProofRun === 'function' &&
      ctx.transport !== null,
  );
  for (const [name, scenario] of SCENARIOS) {
    ctx.signal?.throwIfAborted?.();
    await scenario(ctx);
    ctx.check(`${name} complete`, true);
  }
  ctx.controller.assertConsumed();
}
