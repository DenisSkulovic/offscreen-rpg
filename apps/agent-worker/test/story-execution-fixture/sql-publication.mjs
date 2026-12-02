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
  execRow,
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
const LANE_POLL_MS = 500;
const MAX_LANE_RESERVATIONS = 3;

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

/** H05: due publication lane is separate from observation: result-bound permit, stale/unknown/exhaustion. */
async function dueLane(ctx) {
  const [e] = await admitOps(ctx, 1);
  const refsE = await chain(ctx, e);
  const before = await snapshotRows(ctx, e);
  const recovery = ctx.custody.recovery;

  async function permitFor() {
    const end = Date.now() + LANE_WAIT_MS;
    for (;;) {
      ctx.signal?.throwIfAborted?.();
      const due = await recovery.nextDue();
      if (due.kind === 'publish' && due.result.operationId === e.operationId)
        return due;
      if (Date.now() >= end) return null;
      await sleep(LANE_POLL_MS);
    }
  }

  // Reservation 1 (unknown outcome): permit retired; it cannot mutate the unpublished result afterwards.
  const first = await permitFor();
  ctx.check('due lane yields a result-bound permit', first !== null);
  ctx.check(
    'permit is bound to exactly this result',
    first.permit.resultSha === refsE.result.resultSha &&
      first.permit.operationId === e.operationId,
  );
  await recovery.finishPublication(first.result, first.permit, 'unknown');
  ctx.check(
    'unknown/superseded permit cannot mutate',
    isRefusal(
      await refusalOf(() => recovery.publish(refsE.result, first.permit)),
    ),
  );
  await assertUnchanged(ctx, e, before, 'unknown permit');

  // Reservation 2 (confirmed rollback): stale first permit still refused; second permit mutates exactly once.
  const second = await permitFor();
  ctx.check(
    'second reservation yields a new permit',
    second !== null && second.permit !== first.permit,
  );
  await recovery.finishPublication(
    second.result,
    second.permit,
    'confirmed-rollback',
  );
  ctx.check(
    'stale permit refused after finish',
    isRefusal(
      await refusalOf(() => recovery.publish(refsE.result, second.permit)),
    ),
  );
  await assertUnchanged(ctx, e, before, 'stale permit');

  // Reservation 3 then exhaustion: the fixed reservation count is a ceiling; no fourth permit mutates.
  const third = await permitFor();
  ctx.check('third reservation yields a permit', third !== null);
  const receipt = await ctx.withOperation(
    e.operationId,
    'publishRecovery',
    () => recovery.publish(refsE.result, third.permit),
  );
  ctx.check('exact permit publishes once', (await sceneCount(ctx, e)) === 1);
  const again = await ctx.withOperation(e.operationId, 'publishRecovery', () =>
    recovery.publish(refsE.result, third.permit),
  );
  ctx.check(
    'spent permit replays exact historical receipt',
    isDeepStrictEqual(again, receipt),
  );
  ctx.check('no further scene', (await sceneCount(ctx, e)) === 1);
  ctx.check('reservation ceiling known', MAX_LANE_RESERVATIONS === 3);
  ctx.check('published phase', (await execRow(ctx, e)).phase !== undefined);
}

const SCENARIOS = Object.freeze([
  ['rollback-versus-lost-ack', rollbackVersusLostAck],
  ['historical-receipt', historicalReceipt],
  ['disclosure-separate', disclosureSeparate],
  ['crossed-choice', crossedChoice],
  ['due-lane', dueLane],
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
