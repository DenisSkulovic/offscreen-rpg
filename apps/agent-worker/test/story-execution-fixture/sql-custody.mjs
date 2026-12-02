// D06 E1 SQL effect/terminal custody proof scenarios (15 T03; QUALIFICATION D6-A4, H02/H03). Maintained scenario
// module: constructs actual SQL checks only and connects to nothing on import. `run(ctx)` is invoked by the 14
// runner on an admitted SQL composition over a dedicated disposable database. Every Activity goes through the
// shaped SQL route `ctx.sqlActivity` onto the ONE actual custody (`ctx.custody.activities`); only the origin is
// shaped, never an alternate factory. Refusals are asserted from actual custody rows staying unchanged, never
// from a wrapper-only refusal. Each scenario uses fresh owner/campaign/mission/scene ids. Positive controls pair
// every negative. The helpers exported below are shared by sql-publication.mjs.
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { sql } from 'drizzle-orm';
import {
  CAPTURE_TAG,
  DECISION_KEY,
} from '@offscreen/story-execution/contracts';
import {
  classifyFailure,
  diagnosticPolicy,
  storyExecutionPolicies,
} from '@offscreen/story-execution/server';
import {
  classifyError,
  commitUnknown,
  isRefusal,
  outcomeOf,
  refusalOf,
  rollbackOf,
} from './refusal-proof.mjs';

export const SCENARIO_ID = 'sql-custody';
export const scenarioMetadata = Object.freeze({
  id: SCENARIO_ID,
  suite: 'sql',
  assertions: Object.freeze(['D6-A4']),
});

export const CROSS_FIELDS = Object.freeze([
  'namespaceId',
  'namespaceName',
  'workflowId',
  'runId',
  'workflowType',
  'activityId',
  'activityType',
  'isLocal',
]);
export const ACTIVITY_METHODS = Object.freeze([
  'gate',
  'prepare',
  'read',
  'stage',
  'freezeTerminal',
  'buildBody',
  'seal',
  'saveResult',
  'publish',
]);
const NOTICE_DEFER_MS = 30_000;
const CLAIM_BOUND = 40;

// ---- shared helpers ----------------------------------------------------------------------------------

export const sleep = (ms) => delay(ms);

// Shared exact refusal recognition (refusal-proof.mjs); re-exported for sql-publication.mjs.
export {
  classifyError,
  commitUnknown,
  isRefusal,
  outcomeOf,
  refusalOf,
  rollbackOf,
};

export async function fixtureRows(ctx, query) {
  return ctx.database.transaction(diagnosticPolicy, async (tx) => {
    const res = await tx.execute(query);
    return (res.rows ?? res).map((r) => ({ ...r }));
  });
}

export async function setOwner(ctx, ownerId, patch) {
  await ctx.database.transaction(storyExecutionPolicies.init, (tx) =>
    patch.enabled === undefined
      ? tx.execute(
          sql`UPDATE fixture_owner SET grant_epoch = ${patch.epoch} WHERE owner_id = ${ownerId}`,
        )
      : tx.execute(
          sql`UPDATE fixture_owner SET enabled = ${patch.enabled} WHERE owner_id = ${ownerId}`,
        ),
  );
}

async function seedOwner(ctx, ownerId) {
  await ctx.database.transaction(storyExecutionPolicies.init, (tx) =>
    tx.execute(
      sql`INSERT INTO fixture_owner (owner_id, enabled, grant_epoch) VALUES (${ownerId}, true, 1)`,
    ),
  );
}

export function freshIds(extra = {}) {
  return {
    ownerId: `owner-a4-${randomUUID()}`,
    campaignId: randomUUID(),
    operationId: randomUUID(),
    missionId: randomUUID(),
    sceneId: randomUUID(),
    viewId: randomUUID(),
    ...extra,
  };
}

/** Opening capture, or a decision on `base` (head scene id) at sequence `seq`. */
export function captureFor(ids, decision = null) {
  return [
    CAPTURE_TAG,
    [ids.ownerId, ids.campaignId, ids.operationId, ids.missionId, ids.sceneId],
    decision === null ? 'opening' : 'decision',
    decision === null ? 0 : decision.seq,
    decision === null ? null : decision.base,
    ids.viewId,
    1,
    decision === null ? 'begin' : DECISION_KEY,
  ];
}

const NATIVE_SUITES = Object.freeze(['transport', 'recovery', 'joint']);
const NATIVE_CLAIM_WINDOW_MS = 60_000;
const NATIVE_POLL_MS = 250;
const NATIVE_FOREIGN_DEFER_MS = 1_000;

/**
 * Native claim: real elapsed time, bounded polling. A notice of a different operation is returned through the real
 * managed defer path (short, so the real relay can still see it); nothing is forced, cleared or selected around the
 * outbox. Exact claimed notices are registered in `ctx.heldNotices` so the actual relay can later reclaim them.
 */
async function claimNative(ctx, ops) {
  const wanted = new Map(ops.map((o) => [o.operationId, o]));
  let remaining = wanted.size;
  const end = Date.now() + NATIVE_CLAIM_WINDOW_MS;
  while (remaining > 0) {
    ctx.signal?.throwIfAborted?.();
    if (Date.now() >= end)
      throw new Error('scenario check failed: all notices claimed (window)');
    const notice = await ctx.custody.dispatch.claim();
    if (notice === null) {
      await sleep(NATIVE_POLL_MS);
      continue;
    }
    const op = wanted.get(notice.operationId);
    if (op === undefined || op.notice !== null) {
      await ctx.custody.dispatch.defer(notice, NATIVE_FOREIGN_DEFER_MS);
      await sleep(NATIVE_POLL_MS);
      continue;
    }
    op.notice = notice;
    ctx.heldNotices?.add(notice);
    remaining -= 1;
  }
  ctx.check('all notices claimed', remaining === 0);
}

/** Admit n operations (fresh owner/campaign each unless `reuse` supplies owner/campaign/view and decision). */
export async function admitOps(ctx, n, reuse = null, opts = {}) {
  const ops = [];
  for (let i = 0; i < n; i += 1) {
    const ids =
      reuse === null
        ? freshIds()
        : freshIds({
            ownerId: reuse.ownerId,
            campaignId: reuse.campaignId,
            viewId: reuse.viewId,
          });
    if (reuse === null) await seedOwner(ctx, ids.ownerId);
    const admitted = await ctx.admit(
      captureFor(ids, reuse === null ? null : reuse.decision),
    );
    ctx.check('admitted fresh', admitted.replay === false);
    ops.push({ ...ids, notice: null, snapshot: null, st: null });
  }
  if (NATIVE_SUITES.includes(ctx.suite)) {
    // NATIVE: a pure relay case leaves its notice for the REAL relay; a direct-reservation case claims and
    // initializes explicitly (below) and later relinquishes the exact lease through the managed defer path.
    if (opts.relayOnly === true) return ops;
    await claimNative(ctx, ops);
  } else {
    const wanted = new Map(ops.map((o) => [o.operationId, o]));
    let remaining = wanted.size;
    for (let i = 0; i < CLAIM_BOUND && remaining > 0; i += 1) {
      const notice = await ctx.custody.dispatch.claim();
      ctx.check('notice available', notice !== null);
      const op = wanted.get(notice.operationId);
      if (op === undefined || op.notice !== null) {
        await ctx.custody.dispatch.defer(notice, NOTICE_DEFER_MS);
        continue;
      }
      op.notice = notice;
      remaining -= 1;
    }
    ctx.check('all notices claimed', remaining === 0);
  }
  for (const op of ops) {
    op.snapshot = await ctx.withOperation(op.operationId, 'initialize', () =>
      ctx.custody.dispatch.initialize(op.notice),
    );
  }
  return ops;
}

function observe(ctx, op, observation) {
  return ctx.withOperation(op.operationId, 'recordObservation', () =>
    ctx.custody.dispatch.recordObservation(observation),
  );
}

/** Real reservation, consumed send reporting the chosen Run, exact verify bind; sets op.st (bound snapshot + Run). */
export async function bindOp(ctx, op) {
  const dispatch = ctx.custody.dispatch;
  const runId = randomUUID();
  const absent = await observe(ctx, op, {
    snapshot: op.snapshot,
    kind: 'discover',
    evidence: { kind: 'absent' },
  });
  ctx.check('issued negative', absent.kind === 'negative');
  const reservation = await ctx.withOperation(
    op.operationId,
    'reserveStart',
    () => dispatch.reserveStart(absent.negative, op.notice),
  );
  ctx.check('reserved', reservation.kind === 'reserved');
  const sent = await reservation.permit.consume(async (issued) => ({
    snapshot: issued,
    kind: 'start',
    evidence: { kind: 'positive', candidateRunId: runId },
  }));
  ctx.check('send observed', sent.kind === 'observed');
  const verifying = await observe(ctx, op, sent.observation);
  ctx.check('verify', verifying.kind === 'verify');
  const bound = await observe(ctx, op, {
    snapshot: verifying.snapshot,
    kind: 'verify',
    evidence: { kind: 'running', runId },
  });
  ctx.check(
    'bound',
    bound.kind === 'handoff' && bound.handoff.kind === 'bound',
  );
  op.st = { snapshot: bound.snapshot, runId };
  return op.st;
}

export function act(ctx, op, method, cross, ...args) {
  return ctx.sqlActivity(
    { snapshot: op.st.snapshot, runId: op.st.runId, method, cross },
    ...args,
  );
}

export async function execRow(ctx, op) {
  const rows = (await ctx.inspect(op.operationId)).story_execution;
  ctx.check('one execution row', rows.length === 1);
  return rows[0];
}

/** Detached primary rows of one operation used for exact "unchanged" comparisons. */
export async function snapshotRows(ctx, op) {
  const all = await ctx.inspect(op.operationId);
  const scenes = await fixtureRows(
    ctx,
    sql`SELECT scene_id, campaign_id, sequence, result_sha FROM fixture_scene WHERE campaign_id = ${op.campaignId} ORDER BY sequence`,
  );
  const effects = await fixtureRows(
    ctx,
    sql`SELECT owner_receipt_id, ordinal, request_sha, value_sha, state FROM fixture_effect WHERE operation_id = ${op.operationId} ORDER BY ordinal`,
  );
  return { ...all, scenes, effects };
}

export async function assertUnchanged(ctx, op, before, label) {
  const after = await snapshotRows(ctx, op);
  ctx.check(
    `${label}: primary rows unchanged`,
    isDeepStrictEqual(before, after),
  );
}

/** Run the actual managed chain to the requested step with real SQL; returns every ref reached. */
export async function chain(ctx, op, upTo = 'result') {
  const out = {};
  await bindOp(ctx, op);
  await act(ctx, op, 'gate', null, {
    operationId: op.operationId,
    missionId: op.missionId,
  });
  out.prepared = await act(ctx, op, 'prepare', null, {
    operationId: op.operationId,
    missionId: op.missionId,
  });
  if (upTo === 'prepared') return out;
  out.read = await act(ctx, op, 'read', null, out.prepared);
  out.stage = await act(ctx, op, 'stage', null, out.prepared, out.read);
  if (upTo === 'presented') return out;
  out.delivery = await act(
    ctx,
    op,
    'freezeTerminal',
    null,
    out.prepared,
    [out.read, out.stage],
    'completed',
  );
  out.body = await act(ctx, op, 'buildBody', null, out.delivery);
  out.seal = await act(ctx, op, 'seal', null, out.body);
  out.result = await act(ctx, op, 'saveResult', null, out.seal);
  return out;
}

export function armUnknownCommit(ctx, op, policyName, ordinal) {
  return ctx.controller.arm({
    edge: 'after-commit',
    operationId: op.operationId,
    policyName: `story-execution.${policyName}`,
    ordinal,
    action: 'suppress-ack',
  });
}

// ---- scenarios ---------------------------------------------------------------------------------------

/** H02: overlapping retries reserve/settle once; settled-but-unpresented read cannot reserve/settle stage. */
async function effectSequence(ctx) {
  const [a, b] = await admitOps(ctx, 2);
  for (const op of [a, b]) {
    await bindOp(ctx, op);
    await act(ctx, op, 'gate', null, {
      operationId: op.operationId,
      missionId: op.missionId,
    });
  }
  const refA = { operationId: a.operationId, missionId: a.missionId };
  const prepared = await act(ctx, a, 'prepare', null, refA);
  const replayPrepared = await act(ctx, a, 'prepare', null, refA);
  ctx.check(
    'prepare replay is exact',
    isDeepStrictEqual(prepared, replayPrepared),
  );

  // Overlapping retries of the SAME read settle exactly once and return the same presented ref.
  const [r1, r2] = await Promise.all([
    act(ctx, a, 'read', null, prepared),
    act(ctx, a, 'read', null, prepared),
  ]);
  ctx.check(
    'overlapping reads return one presented ref',
    isDeepStrictEqual(r1, r2),
  );
  const effects = await fixtureRows(
    ctx,
    sql`SELECT ordinal, state FROM fixture_effect WHERE operation_id = ${a.operationId} ORDER BY ordinal`,
  );
  ctx.check(
    'one settled read effect',
    effects.length === 1 &&
      effects[0].ordinal === 1 &&
      effects[0].state === 'settled',
  );
  const lateRead = await act(ctx, a, 'read', null, prepared);
  ctx.check('lost-receipt read replay exact', isDeepStrictEqual(lateRead, r1));

  // Crossed presented ref: another operation's read ref (and a forged field) must not fence stage.
  const refB = { operationId: b.operationId, missionId: b.missionId };
  const preparedB = await act(ctx, b, 'prepare', null, refB);
  const readB = await act(ctx, b, 'read', null, preparedB);
  const before = await snapshotRows(ctx, a);
  ctx.check(
    'crossed read (other operation) refused',
    isRefusal(await refusalOf(act(ctx, a, 'stage', null, prepared, readB))),
  );
  ctx.check(
    'forged read value refused',
    isRefusal(
      await refusalOf(
        act(ctx, a, 'stage', null, prepared, {
          ...r1,
          effectSha: r1.requestSha,
        }),
      ),
    ),
  );
  await assertUnchanged(ctx, a, before, 'crossed read');
  const stage = await act(ctx, a, 'stage', null, prepared, r1);
  ctx.check(
    'positive control: exact presented read stages',
    stage.ordinal === 2,
  );
  const stageAgain = await act(ctx, a, 'stage', null, prepared, r1);
  ctx.check('stage replay exact', isDeepStrictEqual(stage, stageAgain));
  ctx.check(
    'two ordered effects',
    (await snapshotRows(ctx, a)).effects.length === 2,
  );
}

/** Grant revoke before presentation: no new effect and no presentation; re-enable restores the exact path. */
async function revokeBeforePresentation(ctx) {
  const [a] = await admitOps(ctx, 1);
  await bindOp(ctx, a);
  const ref = { operationId: a.operationId, missionId: a.missionId };
  await act(ctx, a, 'gate', null, ref);
  const prepared = await act(ctx, a, 'prepare', null, ref);
  const before = await snapshotRows(ctx, a);
  await setOwner(ctx, a.ownerId, { enabled: false });
  ctx.check(
    'revoked owner refused read',
    isRefusal(await refusalOf(act(ctx, a, 'read', null, prepared))),
  );
  await assertUnchanged(ctx, a, before, 'revoked read');
  await setOwner(ctx, a.ownerId, { enabled: true });
  const read = await act(ctx, a, 'read', null, prepared);
  ctx.check('positive control: restored owner reads', read.ordinal === 1);
}

/** Terminal custody: replay vs same-phase wrong evidence, non-success no result, no invocation after terminal. */
async function terminalCustody(ctx) {
  const [a, n] = await admitOps(ctx, 2);
  const refs = await chain(ctx, a, 'presented');
  const frozen = await act(
    ctx,
    a,
    'freezeTerminal',
    null,
    refs.prepared,
    [refs.read, refs.stage],
    'completed',
  );
  const replay = await act(
    ctx,
    a,
    'freezeTerminal',
    null,
    refs.prepared,
    [refs.read, refs.stage],
    'completed',
  );
  ctx.check(
    'exact status replay returns original delivery',
    isDeepStrictEqual(frozen, replay),
  );
  const before = await snapshotRows(ctx, a);
  ctx.check(
    'same-phase wrong status refused',
    isRefusal(
      await refusalOf(
        act(
          ctx,
          a,
          'freezeTerminal',
          null,
          refs.prepared,
          [refs.read, refs.stage],
          'failed',
        ),
      ),
    ),
  );
  ctx.check(
    'same-phase wrong prefix refused',
    isRefusal(
      await refusalOf(
        act(
          ctx,
          a,
          'freezeTerminal',
          null,
          refs.prepared,
          [refs.read],
          'completed',
        ),
      ),
    ),
  );
  ctx.check(
    'no invocation after terminal',
    isRefusal(await refusalOf(act(ctx, a, 'read', null, refs.prepared))) ||
      (await snapshotRows(ctx, a)).effects.length === 2,
  );
  await assertUnchanged(ctx, a, before, 'wrong terminal evidence');

  // Non-success: classified terminal with owner mark, never a body/seal/result.
  await bindOp(ctx, n);
  const refN = { operationId: n.operationId, missionId: n.missionId };
  await act(ctx, n, 'gate', null, refN);
  const preparedN = await act(ctx, n, 'prepare', null, refN);
  const denied = await act(
    ctx,
    n,
    'freezeTerminal',
    null,
    preparedN,
    [],
    'denied',
  );
  ctx.check(
    'non-success delivery frozen',
    typeof denied.deliveryId === 'string',
  );
  const beforeN = await snapshotRows(ctx, n);
  ctx.check(
    'non-success cannot build a body',
    isRefusal(await refusalOf(act(ctx, n, 'buildBody', null, denied))),
  );
  ctx.check(
    'non-success owner not left admitted',
    beforeN.fixture_operation[0].phase !== 'admitted',
  );
  await assertUnchanged(ctx, n, beforeN, 'non-success body');
}

/** Lost freeze/result ACK after the owner's own phase change replays exact bytes under live authority only. */
async function lostAckReplay(ctx) {
  const [a] = await admitOps(ctx, 1);
  const refs = await chain(ctx, a, 'presented');
  const phaseBefore = (await execRow(ctx, a)).phase;
  const freezeArmed = armUnknownCommit(ctx, a, 'deliver', 1);
  ctx.check(
    'unknown freeze commit surfaces as genuine commit-unknown transaction error',
    await commitUnknown(
      act(
        ctx,
        a,
        'freezeTerminal',
        null,
        refs.prepared,
        [refs.read, refs.stage],
        'completed',
      ),
    ),
  );
  await freezeArmed.arrived;
  const phaseAfter = (await execRow(ctx, a)).phase;
  ctx.check('freeze committed and changed phase', phaseAfter !== phaseBefore);
  const delivery = await act(
    ctx,
    a,
    'freezeTerminal',
    null,
    refs.prepared,
    [refs.read, refs.stage],
    'completed',
  );
  const body = await act(ctx, a, 'buildBody', null, delivery);
  const seal = await act(ctx, a, 'seal', null, body);
  const resultArmed = armUnknownCommit(ctx, a, 'result', 1);
  ctx.check(
    'unknown result commit surfaces as genuine commit-unknown transaction error',
    await commitUnknown(act(ctx, a, 'saveResult', null, seal)),
  );
  await resultArmed.arrived;
  const rowAfter = await execRow(ctx, a);
  ctx.check(
    'result committed: result-ready',
    rowAfter.phase === 'result-ready',
  );
  const first = await act(ctx, a, 'saveResult', null, seal);
  const second = await act(ctx, a, 'saveResult', null, seal);
  ctx.check('result replay is exact bytes', isDeepStrictEqual(first, second));
  const before = await snapshotRows(ctx, a);
  const replayFreeze = await act(
    ctx,
    a,
    'freezeTerminal',
    null,
    refs.prepared,
    [refs.read, refs.stage],
    'completed',
  );
  ctx.check(
    'freeze replay after result is exact',
    isDeepStrictEqual(replayFreeze, delivery),
  );
  await assertUnchanged(ctx, a, before, 'replay');
  // Revoked live authority: replay of saved bytes refuses and discloses nothing; row unchanged.
  await setOwner(ctx, a.ownerId, { enabled: false });
  ctx.check(
    'revoked owner refuses saved result replay',
    isRefusal(await refusalOf(act(ctx, a, 'saveResult', null, seal))),
  );
  await assertUnchanged(ctx, a, before, 'revoked replay');
  await setOwner(ctx, a.ownerId, { enabled: true });
  const restored = await act(ctx, a, 'saveResult', null, seal);
  ctx.check(
    'positive control: restored authority replays exact',
    isDeepStrictEqual(restored, first),
  );
}

/** H03: actual wrapped CustodyRefusal and its safe classification, with no wrapper-only refusal. */
async function wrappedRefusal(ctx) {
  const [a] = await admitOps(ctx, 1);
  await bindOp(ctx, a);
  const ref = { operationId: a.operationId, missionId: a.missionId };
  await act(ctx, a, 'gate', null, ref);
  const prepared = await act(ctx, a, 'prepare', null, ref);
  await setOwner(ctx, a.ownerId, { enabled: false });
  let caught = null;
  try {
    await act(ctx, a, 'read', null, prepared);
  } catch (error) {
    caught = error;
  }
  ctx.check('actual refusal thrown', caught !== null);
  ctx.check(
    'genuine refusal, directly or as direct application cause',
    classifyError(caught).kind === 'refusal',
  );
  const cls = classifyFailure(caught, 'read');
  ctx.check(
    'safe classification: non-retryable known reason',
    cls.retryable === false &&
      cls.reason !== 'internal-failure' &&
      cls.reason !== 'db-transient',
  );
  // A forged refusal-shaped plain Error never classifies as a custody refusal.
  const forged = Object.assign(new Error('provenance'), {
    reason: 'provenance',
  });
  ctx.check(
    'forged refusal is internal failure',
    classifyFailure(forged, 'read').reason === 'internal-failure',
  );
  await setOwner(ctx, a.ownerId, { enabled: true });
  const read = await act(ctx, a, 'read', null, prepared);
  ctx.check('positive control: live owner reads', read.ordinal === 1);
}

/** All nine actual methods on the same custody: eight one-field crossings plus absent origin refuse unchanged. */
async function crossingMatrix(ctx) {
  const [a] = await admitOps(ctx, 1);
  const refs = await chain(ctx, a, 'result');
  const ref = { operationId: a.operationId, missionId: a.missionId };
  const calls = {
    gate: [ref],
    prepare: [ref],
    read: [refs.prepared],
    stage: [refs.prepared, refs.read],
    freezeTerminal: [refs.prepared, [refs.read, refs.stage], 'completed'],
    buildBody: [refs.delivery],
    seal: [refs.body],
    saveResult: [refs.seal],
    publish: [refs.result],
  };
  const before = await snapshotRows(ctx, a);
  for (const method of ACTIVITY_METHODS) {
    // Positive control on the exact historical ref: genuine origin replays without mutation.
    // (gate on a result-ready row may legitimately refuse by phase; it must never refuse as provenance.)
    const exact = await refusalOf(act(ctx, a, method, null, ...calls[method]));
    ctx.check(
      `${method}: exact origin is not a provenance refusal`,
      exact !== 'provenance',
    );
    for (const cross of CROSS_FIELDS) {
      const reason = await refusalOf(
        act(ctx, a, method, cross, ...calls[method]),
      );
      ctx.check(
        `${method}: crossing ${cross} refused provenance`,
        reason === 'provenance',
      );
    }
    const absent = await refusalOf(() =>
      ctx.custody.activities[method](...calls[method]),
    );
    ctx.check(
      `${method}: absent origin refused provenance`,
      absent === 'provenance',
    );
  }
  const after = await snapshotRows(ctx, a);
  // publish above is a positive control that legitimately publishes once; everything else is unchanged.
  ctx.check(
    'effect rows unchanged',
    isDeepStrictEqual(before.effects, after.effects),
  );
  ctx.check(
    'delivery rows unchanged',
    isDeepStrictEqual(
      before.story_execution_delivery,
      after.story_execution_delivery,
    ),
  );
  ctx.check(
    'invocation rows unchanged',
    isDeepStrictEqual(
      before.story_execution_invocation,
      after.story_execution_invocation,
    ),
  );
}

const SCENARIOS = Object.freeze([
  ['effect-sequence', effectSequence],
  ['revoke-before-presentation', revokeBeforePresentation],
  ['terminal-custody', terminalCustody],
  ['lost-ack-replay', lostAckReplay],
  ['wrapped-refusal', wrappedRefusal],
  ['crossing-matrix', crossingMatrix],
]);

export async function run(ctx) {
  ctx.check('sql suite', ctx.suite === 'sql');
  ctx.check(
    'sql route exposed',
    ctx.sqlRoute !== null && ctx.sqlActivity !== null,
  );
  ctx.check(
    'single custody instance',
    typeof ctx.custody?.activities === 'object',
  );
  for (const [name, scenario] of SCENARIOS) {
    ctx.signal?.throwIfAborted?.();
    await scenario(ctx);
    ctx.check(`${name} complete`, true);
  }
  ctx.controller.assertConsumed();
}
