// D06 E1 SQL publication proof scenarios (15 T03; QUALIFICATION D6-A5, H03/H05/H06). Maintained scenario module:
// constructs actual SQL checks only and connects to nothing on import. Publication runs through the ONE actual
// custody (`ctx.sqlActivity` for the native `publish`; `ctx.custody.recovery` for the recovery/receipt-only
// entries). Distinct boundaries use the actual fault edges: `after-scene-insert` (synchronous owner-hook rollback
// inside the publish transaction) versus `after-commit` suppression (caller ACK lost after a real commit).
// Disclosure refusals (revoked/foreign current owner) are asserted separately from provenance crossings.
import { isDeepStrictEqual } from 'node:util';
import { sql } from 'drizzle-orm';
import { FixtureRollback } from './faults.mjs';
import { admissionRefusalOf, rollbackOutcome } from './refusal-proof.mjs';
import {
  act,
  admitOps,
  armUnknownCommit,
  assertUnchanged,
  chain,
  captureFor,
  CROSS_FIELDS,
  fixtureRows,
  freshIds,
  isRefusal,
  commitUnknown,
  refusalOf,
  setOwner,
  sleep,
  snapshotRows,
} from './sql-custody.mjs';

export const SCENARIO_ID = 'sql-publication';
export const scenarioMetadata = Object.freeze({
  id: SCENARIO_ID,
  suite: 'sql',
  assertions: Object.freeze(['D6-A5']),
});

const LANE_WAIT_MS = 35_000;

async function sceneCount(ctx, op) {
  const rows = await fixtureRows(
    ctx,
    sql`SELECT count(*)::int AS n FROM fixture_scene WHERE operation_id = ${op.operationId}`,
  );
  return rows[0].n;
}

async function ownerRow(ctx, op) {
  const rows = (await ctx.inspect(op.operationId)).fixture_operation;
  ctx.check('one owner operation row', rows.length === 1);
  return rows[0];
}

// ---- scenarios ---------------------------------------------------------------------------------------

/** H06: rollback after scene insert (synchronous owner hook) versus commit then lost ACK, distinct boundaries. */
async function rollbackVersusLostAck(ctx) {
  const [a, b] = await admitOps(ctx, 2);
  const refsA = await chain(ctx, a);
  const refsB = await chain(ctx, b);

  // (1) Actual rollback after the owner scene insert: no scene, no head, no receipt, state retained.
  const before = await snapshotRows(ctx, a);
  const armed = ctx.controller.arm({
    edge: 'after-scene-insert',
    operationId: a.operationId,
    sceneId: a.sceneId,
    resultSha: refsA.result.resultSha,
    action: 'rollback',
  });
  const rollbackLabel =
    'rolled-back publish surfaces as the actual FixtureRollback (direct or direct application cause)';
  const rolled = await rollbackOutcome(
    act(ctx, a, 'publish', null, refsA.result),
    FixtureRollback,
  );
  // The check throws on failure with its label, so a failed label carries the safe finite observed outcome.
  ctx.check(
    rolled.ok
      ? rollbackLabel
      : `${rollbackLabel} [observed: ${rolled.outcome}]`,
    rolled.ok,
  );
  await armed.arrived;
  ctx.check('no scene after rollback', (await sceneCount(ctx, a)) === 0);
  ctx.check(
    'owner not published after rollback',
    (await ownerRow(ctx, a)).phase !== 'published',
  );
  await assertUnchanged(ctx, a, before, 'after-scene-insert rollback');
  const receiptA = await act(ctx, a, 'publish', null, refsA.result);
  ctx.check(
    'positive control: retry publishes',
    (await sceneCount(ctx, a)) === 1,
  );

  // (2) Commit succeeded, caller ACK lost: row is published, exact receipt read, replay adds nothing.
  const lost = armUnknownCommit(ctx, b, 'publish', 1);
  ctx.check(
    'unknown publish commit surfaces as genuine commit-unknown transaction error',
    await commitUnknown(act(ctx, b, 'publish', null, refsB.result)),
  );
  await lost.arrived;
  ctx.check('postcommit: scene exists', (await sceneCount(ctx, b)) === 1);
  ctx.check(
    'postcommit: owner published',
    (await ownerRow(ctx, b)).phase === 'published',
  );
  const read = await ctx.withOperation(b.operationId, 'readReceipt', () =>
    ctx.custody.recovery.readReceipt(refsB.result),
  );
  ctx.check('receipt-only read returns exact receipt', read !== null);
  const replay = await act(ctx, b, 'publish', null, refsB.result);
  ctx.check(
    'lost-ACK replay returns exact receipt',
    isDeepStrictEqual(replay, read),
  );
  ctx.check('no extra scene on replay', (await sceneCount(ctx, b)) === 1);
  ctx.check('A receipt present', receiptA !== undefined);
}

/** H03: historical exact receipt after later head; crossings/disclosure/unknown permit leave rows unchanged. */
async function historicalReceipt(ctx) {
  const [a] = await admitOps(ctx, 1);
  const refsA = await chain(ctx, a);
  const receipt = await act(ctx, a, 'publish', null, refsA.result);
  // Later head: a decision on the same campaign publishes after A.
  const [d] = await admitOps(ctx, 1, {
    ownerId: a.ownerId,
    campaignId: a.campaignId,
    viewId: a.viewId,
    decision: { seq: 1, base: a.sceneId },
  });
  const refsD = await chain(ctx, d);
  await act(ctx, d, 'publish', null, refsD.result);
  const heads = await fixtureRows(
    ctx,
    sql`SELECT head_sequence FROM fixture_campaign WHERE campaign_id = ${a.campaignId}`,
  );
  ctx.check('later head advanced', heads[0].head_sequence === 2);

  const before = await snapshotRows(ctx, a);
  const replay = await act(ctx, a, 'publish', null, refsA.result);
  ctx.check(
    'historical replay returns unchanged receipt',
    isDeepStrictEqual(replay, receipt),
  );
  const viaRecovery = await ctx.withOperation(
    a.operationId,
    'publishRecovery',
    () => ctx.custody.recovery.publish(refsA.result, null),
  );
  ctx.check(
    'recovery historical replay exact',
    isDeepStrictEqual(viaRecovery, receipt),
  );
  const viaReceiptOnly = await ctx.custody.recovery.readReceipt(refsA.result);
  ctx.check(
    'receipt-only read exact',
    isDeepStrictEqual(viaReceiptOnly, receipt),
  );
  for (const cross of CROSS_FIELDS) {
    const reason = await refusalOf(act(ctx, a, 'publish', cross, refsA.result));
    ctx.check(
      `published R crossing ${cross} refused provenance`,
      reason === 'provenance',
    );
  }
  ctx.check(
    'absent origin refused provenance',
    (await refusalOf(() => ctx.custody.activities.publish(refsA.result))) ===
      'provenance',
  );
  // Changed result and a fabricated permit cannot mutate or disclose.
  ctx.check(
    'changed result refused',
    isRefusal(
      await refusalOf(
        act(ctx, a, 'publish', null, {
          ...refsA.result,
          resultSha: refsA.result.sealSha,
        }),
      ),
    ),
  );
  const forgedPermit = Object.freeze({
    operationId: a.operationId,
    resultSha: refsA.result.resultSha,
    reservationId: a.sceneId,
  });
  ctx.check(
    'forged permit on published result replays exact receipt only',
    isDeepStrictEqual(
      await ctx.withOperation(a.operationId, 'publishRecovery', () =>
        ctx.custody.recovery.publish(refsA.result, forgedPermit),
      ),
      receipt,
    ),
  );
  await assertUnchanged(ctx, a, before, 'historical');
  ctx.check('zero extra scenes', (await sceneCount(ctx, a)) === 1);
}

/** Disclosure negatives are separate from provenance: revoked/changed-epoch current owner discloses nothing. */
async function disclosureSeparate(ctx) {
  const [a, u] = await admitOps(ctx, 2);
  const refsA = await chain(ctx, a);
  const receipt = await act(ctx, a, 'publish', null, refsA.result);
  const refsU = await chain(ctx, u);
  const before = await snapshotRows(ctx, a);
  const beforeU = await snapshotRows(ctx, u);
  await setOwner(ctx, a.ownerId, { enabled: false });
  ctx.check(
    'revoked owner: published receipt not disclosed (native)',
    isRefusal(await refusalOf(act(ctx, a, 'publish', null, refsA.result))),
  );
  ctx.check(
    'revoked owner: receipt-only read refused',
    isRefusal(await refusalOf(ctx.custody.recovery.readReceipt(refsA.result))),
  );
  await assertUnchanged(ctx, a, before, 'revoked published fact');
  await setOwner(ctx, a.ownerId, { enabled: true });
  await setOwner(ctx, a.ownerId, { epoch: 2 });
  ctx.check(
    'changed epoch: published receipt not disclosed',
    isRefusal(await refusalOf(act(ctx, a, 'publish', null, refsA.result))),
  );
  await assertUnchanged(ctx, a, before, 'epoch changed published fact');
  await setOwner(ctx, a.ownerId, { epoch: 1 });
  ctx.check(
    'positive control: restored owner discloses exact receipt',
    isDeepStrictEqual(
      await act(ctx, a, 'publish', null, refsA.result),
      receipt,
    ),
  );

  // Unpublished result: revoked owner cannot publish; receipt-only absent never mutates.
  await setOwner(ctx, u.ownerId, { enabled: false });
  ctx.check(
    'revoked owner cannot publish unpublished R',
    isRefusal(await refusalOf(act(ctx, u, 'publish', null, refsU.result))),
  );
  await assertUnchanged(ctx, u, beforeU, 'revoked unpublished');
  await setOwner(ctx, u.ownerId, { enabled: true });
  const absent = await refusalOf(
    ctx.custody.recovery.readReceipt(refsU.result),
  );
  ctx.check(
    'receipt-only absent returns null or receipt-absent and never mutates',
    absent === 'resolved' || absent === 'receipt-absent',
  );
  await assertUnchanged(ctx, u, beforeU, 'receipt-only absent');
  // Unknown permit (fabricated) cannot mutate an unpublished R.
  const fake = Object.freeze({
    operationId: u.operationId,
    resultSha: refsU.result.resultSha,
    reservationId: u.sceneId,
  });
  ctx.check(
    'fabricated permit refused',
    isRefusal(
      await refusalOf(() => ctx.custody.recovery.publish(refsU.result, fake)),
    ),
  );
  ctx.check(
    'no permit-less recovery mutation',
    isRefusal(
      await refusalOf(() => ctx.custody.recovery.publish(refsU.result, null)),
    ),
  );
  await assertUnchanged(ctx, u, beforeU, 'unknown permit');
  ctx.check('zero scenes for unpublished', (await sceneCount(ctx, u)) === 0);
}

/** M06 crossed choice: identical continue.v1 key but a foreign head scene is refused before any outbox/row. */
async function crossedChoice(ctx) {
  const [a, b] = await admitOps(ctx, 2);
  const refsA = await chain(ctx, a);
  await act(ctx, a, 'publish', null, refsA.result);
  // B's campaign still has head 0. A decision there based on A's scene (other campaign) is crossed.
  const crossedIds = {
    ownerId: b.ownerId,
    campaignId: b.campaignId,
    viewId: b.viewId,
  };
  // The attempted operation identity is allocated explicitly and admitted directly (not through the claim workflow).
  const attempt = freshIds(crossedIds);
  const campaignOf = async () =>
    fixtureRows(
      ctx,
      sql`SELECT campaign_id, owner_id, head_sequence, head_scene_id, view_id, active_operation_id FROM fixture_campaign WHERE campaign_id = ${b.campaignId}`,
    );
  const frontierBefore = await campaignOf();
  const reason = await admissionRefusalOf(() =>
    ctx.admit(captureFor(attempt, { seq: 1, base: a.sceneId })),
  );
  // admission.mjs: head sequence 0 against a decision at sequence 1 (and no base scene) is a stale frontier.
  ctx.check(
    'crossed choice refused exactly stale before any write',
    reason === 'stale',
  );
  ctx.check(
    'foreign campaign frontier unchanged',
    frontierBefore.length === 1 &&
      isDeepStrictEqual(frontierBefore, await campaignOf()),
  );
  const absent = async (query) => (await fixtureRows(ctx, query))[0].n === 0;
  ctx.check(
    'attempted operation, stage, scene and outbox notice absent by exact identity',
    (await absent(
      sql`SELECT count(*)::int AS n FROM fixture_operation WHERE operation_id = ${attempt.operationId}`,
    )) &&
      (await absent(
        sql`SELECT count(*)::int AS n FROM fixture_stage WHERE operation_id = ${attempt.operationId}`,
      )) &&
      (await absent(
        sql`SELECT count(*)::int AS n FROM fixture_scene WHERE scene_id = ${attempt.sceneId}`,
      )) &&
      (await absent(
        sql`SELECT count(*)::int AS n FROM outbox WHERE id = ${attempt.operationId} OR operation_id = ${attempt.operationId}`,
      )),
  );
  const bRows = await snapshotRows(ctx, b);
  ctx.check(
    'foreign campaign head unchanged (no scene)',
    bRows.scenes.length === 0,
  );
}

// ---- H05 recovery lane ---------------------------------------------------------------------------------
// The actual scheduler (`recovery.nextDue`) is global (ordered by due_at, operation_id) and acts on every due row left
// by earlier scenarios. Foreign observations are NOT given an outcome: each reschedules itself. A foreign publication
// permit is never expected and fails the scenario with safe finite counts. The target's native terminal fact below is
// SQL-tier SUBSTITUTED native evidence applied through the real `applyBoundObservation`; it is not Temporal proof.

const DRIVE_POLL_MS = 250;
const SPACING_1_MS = 10_000;
const SPACING_2_MS = 20_000;
const PUB_WINDOW_MS = 60_000;

const PG_TIMESTAMPTZ =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}(?::?\d{2})?)$/;

/**
 * Epoch milliseconds of a timestamptz as the raw driver path returns it: SQL null -> null, a valid Date, or a
 * timezone-qualified PostgreSQL text timestamp (`2026-12-02 14:03:25.217+00`). Anything else (undefined, an invalid
 * Date, a malformed or zone-less string, any other type) throws a fixed message and is never read as SQL null.
 */
function ms(d) {
  if (d === null) return null;
  if (d instanceof Date) {
    const t = d.getTime();
    if (!Number.isFinite(t)) throw new Error('timestamp: invalid Date');
    return t;
  }
  if (typeof d === 'string') {
    const m = PG_TIMESTAMPTZ.exec(d);
    if (m !== null) {
      const frac = (m[7] ?? '').padEnd(3, '0').slice(0, 3);
      let zone = m[8];
      if (zone !== 'Z') {
        const digits = zone.slice(1).replace(':', '');
        zone = `${zone[0]}${digits.slice(0, 2)}:${digits.slice(2) || '00'}`;
      }
      const t = Date.parse(
        `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.${frac}${zone}`,
      );
      if (Number.isFinite(t)) return t;
    }
    throw new Error('timestamp: malformed string');
  }
  throw new Error('timestamp: unsupported type');
}
const token = (v) =>
  typeof v === 'string' && /^[a-z][a-z0-9-]{0,40}$/.test(v) ? v : 'other';

function newLane() {
  return {
    calls: 0,
    idle: 0,
    settled: 0,
    foreignObserve: 0,
    foreignPublish: 0,
    targetObserve: 0,
    targetPublish: 0,
  };
}

/** Safe finite diagnostic suffix: counts and target scheduling facts only (no payloads, messages or keys). */
function laneNote(lane, st) {
  const l = `calls=${lane.calls} idle=${lane.idle} settled=${lane.settled} foreignObserve=${lane.foreignObserve} foreignPublish=${lane.foreignPublish} targetObserve=${lane.targetObserve} targetPublish=${lane.targetPublish}`;
  if (st === null) return `[lane ${l}]`;
  return `[lane ${l}; target phase=${token(st.phase)} reason=${token(st.reason)} owner=${token(st.ownerPhase)} pubCount=${st.pubCount} window=${st.until !== null} terminal=${st.terminalAt !== null} due=${st.dueAt !== null}]`;
}

async function laneState(ctx, op) {
  const all = await ctx.inspect(op.operationId);
  const x = all.story_execution[0];
  const o = all.fixture_operation[0];
  return Object.freeze({
    phase: x.phase,
    reason: x.reason,
    version: x.version,
    pubCount: x.pub_count,
    token: x.pub_reservation_id,
    reservedAt: ms(x.pub_reserved_at),
    nextAt: ms(x.pub_next_at),
    until: ms(x.pub_until),
    dueAt: ms(x.due_at),
    terminalAt: ms(x.terminal_seen_at),
    observeCount: x.observe_count,
    observeUntil: ms(x.observe_until),
    ownerPhase: o.phase,
    ownerVersion: o.version,
  });
}

/** Saved result/body/seal, invocations, effects, stage, capture and permanent Run: exact and never authorized to change. */
async function custodyCore(ctx, op) {
  const all = await ctx.inspect(op.operationId);
  const x = all.story_execution[0];
  const o = all.fixture_operation[0];
  const effects = await fixtureRows(
    ctx,
    sql`SELECT owner_receipt_id, ordinal, request_sha, value_sha, state FROM fixture_effect WHERE operation_id = ${op.operationId} ORDER BY ordinal`,
  );
  const stage = await fixtureRows(
    ctx,
    sql`SELECT stage_id, fence, sealed_body_sha, seal_bytes, seal_sha FROM fixture_stage WHERE operation_id = ${op.operationId}`,
  );
  return {
    capture: [x.capture_sha, x.capture],
    runId: x.run_id,
    candidateRunId: x.candidate_run_id,
    boundAt: x.bound_at,
    deliveries: all.story_execution_delivery,
    invocations: all.story_execution_invocation,
    effects,
    stage,
    ownerEvidence: [o.capture_sha, o.scene_id, o.base_sequence],
  };
}

/** Owner-side publication facts: scenes, selector head and the owner receipt columns. */
async function publicationFacts(ctx, op) {
  const all = await ctx.inspect(op.operationId);
  const o = all.fixture_operation[0];
  const scenes = await fixtureRows(
    ctx,
    sql`SELECT scene_id, operation_id, sequence, result_sha FROM fixture_scene WHERE campaign_id = ${op.campaignId} ORDER BY sequence`,
  );
  const [campaign] = await fixtureRows(
    ctx,
    sql`SELECT head_sequence, head_scene_id, active_operation_id FROM fixture_campaign WHERE campaign_id = ${op.campaignId}`,
  );
  return {
    scenes,
    campaign,
    receiptNull: o.result_sha === null && o.publication_bytes === null,
  };
}

async function dueHead(ctx) {
  const rows = await fixtureRows(
    ctx,
    sql`SELECT operation_id FROM story_execution WHERE due_at IS NOT NULL AND due_at <= clock_timestamp() ORDER BY due_at ASC, operation_id ASC LIMIT 1`,
  );
  return rows.length === 0 ? null : rows[0].operation_id;
}

/**
 * Drive the ACTUAL global scheduler until it returns `want` ('observe' | 'publish') for the target. Foreign observations are
 * skipped without an outcome; a foreign permit or an unexpected target action fails with safe counts. Bounded, abortable.
 */
async function driveTo(ctx, op, want, lane, waitMs = LANE_WAIT_MS) {
  const recovery = ctx.custody.recovery;
  const end = Date.now() + waitMs;
  for (;;) {
    ctx.signal?.throwIfAborted?.();
    const action = await recovery.nextDue();
    lane.calls += 1;
    if (action.kind === 'observe') {
      if (action.snapshot?.scope?.operationId === op.operationId) {
        lane.targetObserve += 1;
        if (want === 'observe') return action;
        ctx.check(
          `unexpected target observation ${laneNote(lane, await laneState(ctx, op))}`,
          false,
        );
      }
      lane.foreignObserve += 1;
    } else if (action.kind === 'publish') {
      if (action.result?.operationId === op.operationId) {
        lane.targetPublish += 1;
        if (want === 'publish') return action;
        ctx.check(
          `unexpected target publication permit ${laneNote(lane, await laneState(ctx, op))}`,
          false,
        );
      }
      lane.foreignPublish += 1;
      ctx.check(
        `foreign publication permit issued during the lane drive ${laneNote(lane, null)}`,
        false,
      );
    } else if (action.kind === 'settled') {
      lane.settled += 1;
    } else {
      lane.idle += 1;
      await sleep(DRIVE_POLL_MS);
    }
    if (Date.now() >= end) return null;
  }
}

/** Wait (running the real scheduler over foreign due rows) until the target is the head of the due order. */
async function awaitHead(ctx, op, lane, waitMs = LANE_WAIT_MS) {
  const end = Date.now() + waitMs;
  for (;;) {
    ctx.signal?.throwIfAborted?.();
    const head = await dueHead(ctx);
    if (head === op.operationId) return true;
    if (head === null) await sleep(DRIVE_POLL_MS);
    else {
      const action = await ctx.custody.recovery.nextDue();
      lane.calls += 1;
      if (action.kind === 'observe') lane.foreignObserve += 1;
      else if (action.kind === 'publish') {
        lane.foreignPublish += 1;
        ctx.check(
          `foreign publication permit issued while awaiting the target ${laneNote(lane, null)}`,
          false,
        );
      } else if (action.kind === 'settled') lane.settled += 1;
      else lane.idle += 1;
    }
    if (Date.now() >= end) return false;
  }
}

/** Check whose label carries the safe finite lane note ONLY on failure (passing labels stay deterministic). */
async function checkLane(ctx, label, ok, lane, op) {
  ctx.check(
    ok
      ? label
      : `${label} ${laneNote(lane, op === null ? null : await laneState(ctx, op))}`,
    ok,
  );
}

async function expectReason(ctx, label, subject, reason) {
  const got = await refusalOf(subject);
  ctx.check(
    got === reason
      ? label
      : `${label} [observed: ${token(got.replace(/^non-refusal:/, 'non-refusal-'))}]`,
    got === reason,
  );
}

/** Arm the actual owner rollback, run one REAL recovery publication attempt with the permit and require the typed rollback. */
async function rollbackAttempt(ctx, op, refs, permit, label) {
  const armed = ctx.controller.arm({
    edge: 'after-scene-insert',
    operationId: op.operationId,
    sceneId: op.sceneId,
    resultSha: refs.result.resultSha,
    action: 'rollback',
  });
  const r = await rollbackOutcome(
    ctx.withOperation(op.operationId, 'publishRecovery', () =>
      ctx.custody.recovery.publish(refs.result, permit),
    ),
    FixtureRollback,
  );
  ctx.check(
    r.ok
      ? `${label}: typed FixtureRollback`
      : `${label}: typed FixtureRollback [observed: ${r.outcome}]`,
    r.ok,
  );
  await armed.arrived;
  ctx.check(`${label}: armed fault consumed at the exact coordinates`, true);
}

function sameState(a, b) {
  return isDeepStrictEqual(a, b);
}

/** Precise, authorized-change-only assertions after a rolled-back publication attempt (no scheduler transition happened). */
async function assertNoMutation(ctx, op, core, facts, state, label) {
  ctx.check(
    `${label}: saved result, invocations, effects, stage and Run exact`,
    isDeepStrictEqual(core, await custodyCore(ctx, op)),
  );
  const f = await publicationFacts(ctx, op);
  ctx.check(
    `${label}: no scene, selector advance or owner receipt`,
    isDeepStrictEqual(facts, f) &&
      f.scenes.length === facts.scenes.length &&
      f.receiptNull,
  );
  ctx.check(
    `${label}: execution and owner scheduling state unchanged`,
    sameState(state, await laneState(ctx, op)),
  );
}

/** Admit, run the chain, obtain the target's authentic observe snapshot, apply the substituted terminal, return facts. */
async function preparedTerminal(ctx, lane, who) {
  const [t] = await admitOps(ctx, 1);
  const refs = await chain(ctx, t);
  const core0 = await custodyCore(ctx, t);
  const facts0 = await publicationFacts(ctx, t);
  const s0 = await laneState(ctx, t);
  ctx.check(
    `${who}: complete result, execution result-ready, owner running, no terminal, no window`,
    s0.phase === 'result-ready' &&
      s0.ownerPhase === 'running' &&
      s0.terminalAt === null &&
      s0.until === null &&
      s0.pubCount === 0,
  );
  ctx.check(
    `${who}: result is sealed and unpublished`,
    facts0.receiptNull && facts0.scenes.length === 0,
  );

  const obs = await driveTo(ctx, t, 'observe', lane);
  await checkLane(
    ctx,
    `${who}: scheduler yields an observation for the target`,
    obs !== null,
    lane,
    t,
  );
  ctx.check(
    `${who}: observation snapshot is exactly the target operation and its permanent Run`,
    obs.snapshot.scope.operationId === t.operationId &&
      obs.snapshot.runId === t.st.runId,
  );
  const applied = await ctx.custody.recovery.applyBoundObservation({
    snapshot: obs.snapshot,
    kind: 'terminal',
  });
  ctx.check(
    `${who}: substituted terminal applied through the real recovery (SQL tier, not Temporal evidence)`,
    applied === 'applied',
  );
  const s1 = await laneState(ctx, t);
  ctx.check(
    `${who}: terminal fact is sticky and set; window not yet open`,
    s1.terminalAt !== null &&
      s1.until === null &&
      s1.phase === 'result-ready' &&
      s1.dueAt !== null,
  );
  ctx.check(
    `${who}: a second terminal application is stale (sticky)`,
    (await ctx.custody.recovery.applyBoundObservation({
      snapshot: obs.snapshot,
      kind: 'terminal',
    })) === 'stale',
  );
  await expectReason(
    ctx,
    `${who}: normal native publication is refused after the terminal`,
    () => act(ctx, t, 'publish', null, refs.result),
    'native-terminal',
  );
  ctx.check(
    `${who}: refused native publication left everything unchanged`,
    sameState(s1, await laneState(ctx, t)) &&
      isDeepStrictEqual(core0, await custodyCore(ctx, t)) &&
      isDeepStrictEqual(facts0, await publicationFacts(ctx, t)),
  );
  return { t, refs, core0, facts0, s1 };
}

/** H05: due publication lane is separate from observation: authentic observe -> terminal -> window -> permits. */
async function dueLane(ctx) {
  const recovery = ctx.custody.recovery;
  const lane = newLane();
  const {
    t: e,
    refs: refsE,
    core0,
    facts0,
    s1,
  } = await preparedTerminal(ctx, lane, 'lane');

  // Reservation 1: window opens once, owner/execution held for the native terminal, 10 s spacing.
  const first = await driveTo(ctx, e, 'publish', lane);
  await checkLane(
    ctx,
    'due lane yields a result-bound permit',
    first !== null,
    lane,
    e,
  );
  ctx.check(
    'permit is bound to exactly this result',
    first.permit.resultSha === refsE.result.resultSha &&
      first.permit.operationId === e.operationId,
  );
  const r1 = await laneState(ctx, e);
  ctx.check(
    'reservation 1: held for native-terminal, count 1, token matches the permit',
    r1.phase === 'held' &&
      r1.reason === 'native-terminal' &&
      r1.ownerPhase === 'held' &&
      r1.pubCount === 1 &&
      r1.token === first.permit.reservationId,
  );
  ctx.check(
    'reservation 1: window initialized exactly 60 s from the reservation, due after 10 s spacing',
    r1.until !== null &&
      r1.until - r1.reservedAt === PUB_WINDOW_MS &&
      r1.nextAt - r1.reservedAt === SPACING_1_MS &&
      r1.dueAt === Math.min(r1.nextAt, r1.until),
  );
  ctx.check(
    'reservation 1: observation lane columns untouched by the publication lane',
    r1.observeCount === s1.observeCount &&
      r1.observeUntil === s1.observeUntil &&
      r1.terminalAt === s1.terminalAt,
  );
  ctx.check(
    'reservation 1: saved result, invocations, effects, stage and Run exact',
    isDeepStrictEqual(core0, await custodyCore(ctx, e)),
  );
  const factsR1 = await publicationFacts(ctx, e);
  ctx.check(
    'reservation 1: no scene, selector advance or receipt',
    isDeepStrictEqual(facts0, factsR1),
  );

  // Real attempt 1 with the actual owner rollback; then the confirmed-rollback disposition retains count, window and due.
  await rollbackAttempt(ctx, e, refsE, first.permit, 'attempt 1');
  await assertNoMutation(ctx, e, core0, factsR1, r1, 'attempt 1 rollback');
  await recovery.finishPublication(
    first.result,
    first.permit,
    'confirmed-rollback',
  );
  ctx.check(
    'confirmed-rollback retains the reservation, window and due',
    sameState(r1, await laneState(ctx, e)),
  );
  await expectReason(
    ctx,
    'consumed permit refuses fresh mutation (permit-invalid)',
    () => recovery.publish(refsE.result, first.permit),
    'permit-invalid',
  );
  await expectReason(
    ctx,
    'a null permit refuses fresh recovery mutation (permit-invalid)',
    () => recovery.publish(refsE.result, null),
    'permit-invalid',
  );
  await assertNoMutation(ctx, e, core0, factsR1, r1, 'consumed permit refusal');

  // Reservation 2 after the real 10 s spacing. Caller disposition 'unknown' is SIMULATED (no attempt, no database
  // evidence): it must leave all durable state exactly as reserved, and the permit is later superseded.
  const second = await driveTo(ctx, e, 'publish', lane);
  await checkLane(
    ctx,
    'second reservation yields a new permit',
    second !== null && second.permit !== first.permit,
    lane,
    e,
  );
  const r2 = await laneState(ctx, e);
  ctx.check(
    'reservation 2: count 2, new token, spacing at least 10 s, 20 s next spacing, window not reset',
    r2.pubCount === 2 &&
      r2.token === second.permit.reservationId &&
      r2.token !== r1.token &&
      r2.reservedAt - r1.reservedAt >= SPACING_1_MS &&
      r2.nextAt - r2.reservedAt === SPACING_2_MS &&
      r2.dueAt === Math.min(r2.nextAt, r2.until) &&
      r2.until === r1.until &&
      r2.phase === 'held' &&
      r2.ownerPhase === 'held',
  );
  await recovery.finishPublication(second.result, second.permit, 'unknown');
  ctx.check(
    'simulated caller-unknown disposition changes nothing durable (no database evidence claimed)',
    sameState(r2, await laneState(ctx, e)),
  );
  await assertNoMutation(ctx, e, core0, factsR1, r2, 'reservation 2');

  // Reservation 3 supersedes the unused second permit; the final genuine permit publishes the exact saved result once.
  const third = await driveTo(ctx, e, 'publish', lane);
  await checkLane(
    ctx,
    'third reservation yields a permit',
    third !== null,
    lane,
    e,
  );
  const r3 = await laneState(ctx, e);
  ctx.check(
    'reservation 3: count 3, new token, spacing at least 20 s, no next spacing, due at the window end, window not reset',
    r3.pubCount === 3 &&
      r3.token === third.permit.reservationId &&
      r3.token !== r2.token &&
      r3.reservedAt - r2.reservedAt >= SPACING_2_MS &&
      r3.nextAt === null &&
      r3.dueAt === r3.until &&
      r3.until === r1.until,
  );
  await expectReason(
    ctx,
    'superseded unused permit cannot mutate after a later reservation',
    () => recovery.publish(refsE.result, second.permit),
    'permit-invalid',
  );
  await expectReason(
    ctx,
    'spent first permit still refused',
    () => recovery.publish(refsE.result, first.permit),
    'permit-invalid',
  );
  await assertNoMutation(
    ctx,
    e,
    core0,
    factsR1,
    r3,
    'superseded permit refusals',
  );

  const receipt = await ctx.withOperation(
    e.operationId,
    'publishRecovery',
    () => recovery.publish(refsE.result, third.permit),
  );
  const pub = await publicationFacts(ctx, e);
  ctx.check(
    'exact permit publishes exactly one scene',
    pub.scenes.length === 1 &&
      pub.scenes[0].operation_id === e.operationId &&
      pub.scenes[0].result_sha === refsE.result.resultSha &&
      pub.campaign.head_sequence === facts0.campaign.head_sequence + 1 &&
      pub.campaign.head_scene_id === e.sceneId,
  );
  const done = await laneState(ctx, e);
  ctx.check(
    'published phase and closed due on both owner and execution',
    done.phase === 'published' &&
      done.ownerPhase === 'published' &&
      done.dueAt === null &&
      done.until === r1.until,
  );
  ctx.check(
    'saved result, invocations, effects, stage and Run exact after publication',
    isDeepStrictEqual(core0, await custodyCore(ctx, e)),
  );
  const again = await ctx.withOperation(e.operationId, 'publishRecovery', () =>
    recovery.publish(refsE.result, third.permit),
  );
  ctx.check(
    'spent permit replays the exact historical receipt',
    isDeepStrictEqual(again, receipt),
  );
  ctx.check(
    'read receipt equals the original receipt',
    isDeepStrictEqual(await recovery.readReceipt(refsE.result), receipt),
  );
  ctx.check(
    'no further scene',
    (await publicationFacts(ctx, e)).scenes.length === 1,
  );
}

/**
 * H05 exhaustion on an independent fresh operation: reservation 1 is an unknown reservation COMMIT (no permit),
 * reservations 2 and 3 are real rollbacks; the real scheduler then cannot issue a fourth. Observation-horizon EXPIRY
 * is not exercised (the horizon is 600 s and production constants are unchanged); only independence of the
 * publication counters from the observation columns is asserted.
 */
async function exhaustion(ctx) {
  const recovery = ctx.custody.recovery;
  const lane = newLane();
  const {
    t: x,
    refs,
    core0,
    facts0,
    s1,
  } = await preparedTerminal(ctx, lane, 'exhaustion');

  // Reservation 1: the reservation transaction COMMITS but its acknowledgement is lost (reconcile, ordinal 2: after the locator).
  await checkLane(
    ctx,
    'target is the head of the due order',
    await awaitHead(ctx, x, lane),
    lane,
    x,
  );
  const lost = armUnknownCommit(ctx, x, 'reconcile', 2);
  ctx.check(
    'unknown reservation commit surfaces as the genuine commit-unknown error and returns no permit',
    await commitUnknown(
      ctx.withOperation(x.operationId, 'reconcile', () => recovery.nextDue()),
    ),
  );
  await lost.arrived;
  const u1 = await laneState(ctx, x);
  ctx.check(
    'committed reservation 1 is durable: count 1, token, window, held for native-terminal, 10 s spacing',
    u1.pubCount === 1 &&
      typeof u1.token === 'string' &&
      u1.phase === 'held' &&
      u1.reason === 'native-terminal' &&
      u1.ownerPhase === 'held' &&
      u1.until - u1.reservedAt === PUB_WINDOW_MS &&
      u1.nextAt - u1.reservedAt === SPACING_1_MS &&
      u1.dueAt === Math.min(u1.nextAt, u1.until),
  );
  const forged = Object.freeze({
    operationId: x.operationId,
    resultSha: refs.result.resultSha,
    reservationId: u1.token,
  });
  await expectReason(
    ctx,
    'a permit cannot be reconstructed from the durable reservation token',
    () => recovery.publish(refs.result, forged),
    'permit-invalid',
  );
  await assertNoMutation(ctx, x, core0, facts0, u1, 'unknown reservation');

  // Reservations 2 and 3: real owner rollbacks, each with its genuine permit.
  const second = await driveTo(ctx, x, 'publish', lane);
  await checkLane(
    ctx,
    'reservation 2 yields a permit',
    second !== null,
    lane,
    x,
  );
  const u2 = await laneState(ctx, x);
  ctx.check(
    'reservation 2: count 2, new token, spacing at least 10 s, 20 s next spacing, window not reset',
    u2.pubCount === 2 &&
      u2.token === second.permit.reservationId &&
      u2.token !== u1.token &&
      u2.reservedAt - u1.reservedAt >= SPACING_1_MS &&
      u2.nextAt - u2.reservedAt === SPACING_2_MS &&
      u2.until === u1.until,
  );
  await rollbackAttempt(ctx, x, refs, second.permit, 'exhaustion attempt 2');
  await assertNoMutation(
    ctx,
    x,
    core0,
    facts0,
    u2,
    'exhaustion attempt 2 rollback',
  );
  await recovery.finishPublication(
    second.result,
    second.permit,
    'confirmed-rollback',
  );
  ctx.check(
    'reservation 2 retained after the confirmed rollback',
    sameState(u2, await laneState(ctx, x)),
  );

  const third = await driveTo(ctx, x, 'publish', lane);
  await checkLane(
    ctx,
    'reservation 3 yields a permit',
    third !== null,
    lane,
    x,
  );
  const u3 = await laneState(ctx, x);
  ctx.check(
    'reservation 3: count 3, new token, spacing at least 20 s, no next spacing, window not reset',
    u3.pubCount === 3 &&
      u3.token === third.permit.reservationId &&
      u3.token !== u2.token &&
      u3.reservedAt - u2.reservedAt >= SPACING_2_MS &&
      u3.nextAt === null &&
      u3.dueAt === u3.until &&
      u3.until === u1.until,
  );
  await rollbackAttempt(ctx, x, refs, third.permit, 'exhaustion attempt 3');
  await assertNoMutation(
    ctx,
    x,
    core0,
    facts0,
    u3,
    'exhaustion attempt 3 rollback',
  );
  await recovery.finishPublication(
    third.result,
    third.permit,
    'confirmed-rollback',
  );

  const closed = await laneState(ctx, x);
  ctx.check(
    'exhausted: due row closed, count 3, token and window retained, obstruction retained',
    closed.dueAt === null &&
      closed.pubCount === 3 &&
      closed.token === u3.token &&
      closed.until === u1.until &&
      closed.phase === 'held' &&
      closed.reason === 'native-terminal' &&
      closed.ownerPhase === 'held',
  );
  ctx.check(
    'exhausted: saved result, invocations, effects, stage and Run exact; no scene or receipt',
    isDeepStrictEqual(core0, await custodyCore(ctx, x)) &&
      isDeepStrictEqual(facts0, await publicationFacts(ctx, x)),
  );
  ctx.check(
    'publication lane left the observation columns untouched (expiry independence not claimed)',
    closed.observeCount === s1.observeCount &&
      closed.observeUntil === s1.observeUntil &&
      closed.terminalAt === s1.terminalAt,
  );

  // The real scheduler cannot issue a fourth permit, and native execution is not reopened.
  const end = Date.now() + 3_000;
  let fourth = false;
  while (Date.now() < end) {
    ctx.signal?.throwIfAborted?.();
    const action = await recovery.nextDue();
    lane.calls += 1;
    if (
      action.kind === 'publish' &&
      action.result?.operationId === x.operationId
    )
      fourth = true;
    if (action.kind === 'idle') await sleep(DRIVE_POLL_MS);
  }
  await checkLane(
    ctx,
    'real scheduler issues no fourth permit',
    !fourth,
    lane,
    x,
  );
  await expectReason(
    ctx,
    'exhausted spent permit still refuses mutation (permit-invalid)',
    () => recovery.publish(refs.result, third.permit),
    'permit-invalid',
  );
  await expectReason(
    ctx,
    'native execution is not reopened (owner no longer running)',
    () => act(ctx, x, 'publish', null, refs.result),
    'stale',
  );
  ctx.check(
    'state after the fourth-permit attempts is unchanged',
    sameState(closed, await laneState(ctx, x)) &&
      isDeepStrictEqual(facts0, await publicationFacts(ctx, x)),
  );
}

/** Test-only access to the lane driver for offline proof with a fake scheduler. */
export const laneInternals = Object.freeze({
  driveTo,
  newLane,
  laneNote,
  ms,
  laneState,
});

const SCENARIOS = Object.freeze([
  ['rollback-versus-lost-ack', rollbackVersusLostAck],
  ['historical-receipt', historicalReceipt],
  ['disclosure-separate', disclosureSeparate],
  ['crossed-choice', crossedChoice],
  ['due-lane', dueLane],
  ['due-lane-exhaustion', exhaustion],
]);

export async function run(ctx) {
  ctx.check('sql suite', ctx.suite === 'sql');
  ctx.check(
    'sql route exposed',
    ctx.sqlRoute !== null && ctx.sqlActivity !== null,
  );
  ctx.check(
    'custody recovery present',
    typeof ctx.custody?.recovery === 'object',
  );
  for (const [name, scenario] of SCENARIOS) {
    ctx.signal?.throwIfAborted?.();
    await scenario(ctx);
    ctx.check(`${name} complete`, true);
  }
  ctx.controller.assertConsumed();
}
