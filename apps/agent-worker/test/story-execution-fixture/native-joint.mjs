// D06 E1 integrated native journey (16 T03; QUALIFICATION D6-A8; CONSTRUCTION 5.2 / 5.3 / 7.2).
// Maintained scenario module for the NATIVE joint suite: `run(ctx)` is invoked by the fixed native suite on an
// admitted native composition (actual relay, actual SDK transport, actual Worker generation). It connects to nothing
// on import and never reads ctx.sqlRoute / ctx.sqlActivity. Opening then actual continuation on one campaign, a crossed
// prior-base same-key refusal, exact custody/owner/delivery/Run correlation with the original raw start bytes, one
// controlled same-Run interruption (lost ack + Worker replacement), one owned cancel with exact terminal evidence, and a
// provider-free assertion. Publication-only recovery is owned by native-recovery (16 T02), not repeated here. Cleanup is
// the runner's tracked shutdown (inventory + lease); this module never terminates or forgets a Run itself.
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { setTimeout } from 'node:timers';
import { isDeepStrictEqual } from 'node:util';
import { sql } from 'drizzle-orm';
import {
  admitOps,
  assertUnchanged,
  execRow,
  fixtureRows,
  isRefusal,
  snapshotRows,
} from './sql-custody.mjs';

export const SCENARIO_ID = 'native-joint';
export const scenarioMetadata = Object.freeze({
  id: SCENARIO_ID,
  suite: 'joint',
  assertions: Object.freeze(['D6-A8']),
});

const RELAY_WINDOW_MS = 90_000;
const RELAY_PAUSE_MS = 500;
const POLL_BOUND = 60;
const POLL_MS = 500;
const BUDGET_MS = 5000;
const PROVIDER_ENV =
  /(OPENAI|ANTHROPIC|GEMINI|GOOGLE_API|OPENROUTER|AZURE_OPENAI|MISTRAL|COHERE|API_KEY|_PROVIDER_|LLM_)/i;
const PROXY_ENV = /^(https?_proxy|all_proxy)$/i;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
async function headSequence(ctx, op) {
  const rows = await fixtureRows(
    ctx,
    sql`SELECT head_sequence FROM fixture_campaign WHERE campaign_id = ${op.campaignId}`,
  );
  return rows[0]?.head_sequence ?? null;
}
async function sceneRows(ctx, op) {
  return fixtureRows(
    ctx,
    sql`SELECT scene_id, sequence, result_sha FROM fixture_scene WHERE operation_id = ${op.operationId} ORDER BY sequence`,
  );
}
async function ownerPhase(ctx, op) {
  const rows = (await ctx.inspect(op.operationId)).fixture_operation;
  ctx.check('one owner row', rows.length === 1);
  return rows[0].phase;
}

/** Real negative -> real reservation -> consumed actual submit (one physical start). */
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
    snap,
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

/** Opening or continuation admitted, actual start, actual bind; returns the owned Run identity. */
async function admitAndStart(ctx, reuse, arm = null) {
  const [op] = await admitOps(ctx, 1, reuse);
  ctx.check(
    'notice correlates with operation',
    op.notice.operationId === op.operationId,
  );
  const target = await reserveAndSubmit(ctx, op);
  const armed = arm === null ? [] : arm(op, target);
  await relayUntil(
    ctx,
    'Run binds',
    async () => (await execRow(ctx, op)).run_id !== null,
  );
  const row = await execRow(ctx, op);
  ctx.check('bound the submitted Run', row.run_id === target.runId);
  ctx.check('exactly one physical start', row.start_count === 1);
  return { op, target, armed };
}

/** Exact owned Run history: event 1, own chain, raw start bytes equal the journaled snapshot bytes. */
async function checkHistory(ctx, op, target) {
  const route = target.snap.route;
  const startBytes = target.snap.start?.bytes;
  ctx.check('journaled start bytes available', startBytes !== undefined);
  const h = await ctx.nativeHistory(target.workflowId, target.runId, {
    descriptor: {
      workflowId: target.workflowId,
      type: route[3],
      queue: route[4],
    },
    startBytes,
  });
  ctx.check('first event is event 1', h.first.eventId === 1);
  ctx.check(
    'first event own chain',
    h.first.firstExecutionRunId === target.runId,
  );
  ctx.check(
    'raw start bytes equal the journaled bytes',
    Buffer.compare(h.first.rawStartBytes, Buffer.from(startBytes)) === 0,
  );
  ctx.check('no continued-from Run', h.first.continuedExecutionRunId === null);
}

/** Completed Run with exact custody/owner/delivery/Run correlation. */
async function completeAndCorrelate(ctx, op, target, headAfter) {
  const status = await ctx.awaitExactTerminal(target.workflowId, target.runId);
  ctx.check('Run completed', status === 'completed');
  await until(
    ctx,
    'head published',
    async () => (await headSequence(ctx, op)) === headAfter,
  );
  const row = await execRow(ctx, op);
  ctx.check('same bound Run', row.run_id === target.runId);
  ctx.check('no second start', row.start_count === 1);
  const all = await ctx.inspect(op.operationId);
  ctx.check('one receipt', all.story_execution_delivery.length === 1);
  ctx.check('one scene', (await sceneRows(ctx, op)).length === 1);
  ctx.check(
    'owner publication present',
    (await ownerPhase(ctx, op)) === 'published',
  );
  await checkHistory(ctx, op, target);
}

// ---- scenarios ---------------------------------------------------------------------------------------

/** A8 provider-free: no provider credential/proxy configuration is reachable from this process. Names only. */
function providerFree(ctx) {
  const bad = Object.keys(process.env).filter(
    (k) => PROVIDER_ENV.test(k) || PROXY_ENV.test(k),
  );
  ctx.check(
    'no provider credential or proxy configuration reachable',
    bad.length === 0,
  );
}

/** Opening then actual continuation, crossed same-key refusal, controlled same-Run interruption, owned cancel. */
async function journey(ctx) {
  providerFree(ctx);
  // Opening.
  const opening = await admitAndStart(ctx, null);
  await completeAndCorrelate(ctx, opening.op, opening.target, 1);
  const a = opening.op;
  const reuse = (seq, base) => ({
    ownerId: a.ownerId,
    campaignId: a.campaignId,
    viewId: a.viewId,
    decision: { seq, base },
  });
  const aScenes = await sceneRows(ctx, a);

  // Continuation on the original choice/base: distinct operation, workflow and Run.
  const cont = await admitAndStart(ctx, reuse(1, a.sceneId));
  ctx.check(
    'continuation is a distinct native identity',
    cont.target.workflowId !== opening.target.workflowId &&
      cont.target.runId !== opening.target.runId,
  );
  await completeAndCorrelate(ctx, cont.op, cont.target, 2);
  ctx.check(
    'opening scene unchanged by continuation',
    isDeepStrictEqual(await sceneRows(ctx, a), aScenes),
  );

  // M06: same continue key against the PRIOR base after the head advanced is refused before any row/outbox.
  const before = await snapshotRows(ctx, cont.op);
  let reason = 'resolved';
  try {
    await admitOps(ctx, 1, reuse(1, a.sceneId));
  } catch (error) {
    reason = error?.reason ?? `non-refusal:${error?.name ?? 'unknown'}`;
  }
  ctx.check('crossed prior-base same-key refused', isRefusal(reason));
  await assertUnchanged(ctx, cont.op, before, 'crossed prior base');
  ctx.check('head unchanged by refusal', (await headSequence(ctx, a)) === 2);

  // Controlled same-Run interruption: committed publish response lost, Worker replaced, same Run completes once.
  const lastBase = cont.op.sceneId;
  const third = await admitAndStart(ctx, reuse(2, lastBase), (op, target) => [
    ctx.controller.arm({
      edge: 'after-activity',
      operationId: op.operationId,
      action: 'suppress-ack',
      ...attempt(target, 'publish', 'publish', 1),
    }),
  ]);
  await third.armed[0].arrived;
  const committed = await sceneRows(ctx, third.op);
  ctx.check('attempt 1 committed exactly one scene', committed.length === 1);
  await ctx.replaceWorker();
  const mid = await execRow(ctx, third.op);
  ctx.check(
    'local Worker stop is not a remote terminal',
    mid.terminal_seen_at === null,
  );
  await completeAndCorrelate(ctx, third.op, third.target, 3);
  ctx.check(
    'physical retry left one effect',
    isDeepStrictEqual(await sceneRows(ctx, third.op), committed),
  );
  ctx.controller.assertConsumed();

  // Owned cancel: exact terminal evidence from native reads; the Run is held before its first Activity.
  const held = await admitAndStart(
    ctx,
    reuse(3, third.op.sceneId),
    (op, target) => [
      ctx.controller.arm({
        edge: 'before-activity',
        operationId: op.operationId,
        action: 'pause',
        ...attempt(target, 'prepare', 'prepare', 1),
      }),
    ],
  );
  try {
    await held.armed[0].arrived;
    const status = await ctx.interruptOwnedRun(
      held.target.workflowId,
      held.target.runId,
      'cancel',
    );
    ctx.check(
      'cancelled Run is terminal and not completed',
      status !== 'completed',
    );
    ctx.check(
      'cancelled Run created no scene',
      (await sceneRows(ctx, held.op)).length === 0,
    );
    ctx.check(
      'head not advanced by cancelled Run',
      (await headSequence(ctx, a)) === 3,
    );
  } finally {
    held.armed[0].release();
  }
  ctx.controller.assertConsumed();
}

export async function run(ctx) {
  ctx.check('joint suite', ctx.suite === 'joint');
  ctx.check(
    'sql-only route absent',
    ctx.sqlRoute === null && ctx.sqlActivity === null,
  );
  ctx.check(
    'actual native members present',
    typeof ctx.relayOnce === 'function' &&
      typeof ctx.nativeHistory === 'function' &&
      typeof ctx.interruptOwnedRun === 'function' &&
      ctx.transport !== null,
  );
  await journey(ctx);
  ctx.controller.assertConsumed();
}
