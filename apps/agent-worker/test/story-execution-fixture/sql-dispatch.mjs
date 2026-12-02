// D06 E1 SQL dispatch/bind/ACK race proof scenarios (15 T02; QUALIFICATION D6-A3, H02/H04). Maintained
// scenario module: constructs actual SQL checks only; it connects to nothing on import. `run(ctx)` is invoked
// by the 14 runner on an admitted SQL composition over a dedicated disposable database. All proof goes through
// the ONE custody dispatch instance (`ctx.custody.dispatch`) and the shaped SQL-only route (`ctx.sqlRoute`,
// `ctx.sqlActivity`); evidence is SQL-shaped, never a native claim. Every operation uses its own unique owner,
// campaign, mission and scene ids, so scenarios never touch another scenario's rows. Positive controls pair
// every negative: the same call with the one differing input succeeds in the same scenario.
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { CAPTURE_TAG } from '@offscreen/story-execution/contracts';
import { storyExecutionPolicies } from '@offscreen/story-execution/server';
import { commitUnknown, refusalOf } from './refusal-proof.mjs';

export const SCENARIO_ID = 'sql-dispatch';
export const scenarioMetadata = Object.freeze({
  id: SCENARIO_ID,
  suite: 'sql',
  assertions: Object.freeze(['D6-A3']),
});

const CROSS_FIELDS = Object.freeze([
  'namespaceId',
  'namespaceName',
  'workflowId',
  'runId',
  'workflowType',
  'activityId',
  'activityType',
  'isLocal',
]);
// reserveStart performs its separate managed `current` lease read (policy ack) before the locked reservation
// transaction, so the reservation commit is the second transaction ordinal of that invocation scope.
const RESERVE_COMMIT_ORDINAL = 2;
const NOTICE_DEFER_MS = 30_000;
const CLAIM_BOUND = 40;

// ---- helpers -----------------------------------------------------------------------------------------

function dispatchOf(ctx) {
  return ctx.custody.dispatch;
}

async function seedOwner(ctx, ownerId) {
  await ctx.database.transaction(storyExecutionPolicies.init, (tx) =>
    tx.execute(
      sql`INSERT INTO fixture_owner (owner_id, enabled, grant_epoch) VALUES (${ownerId}, true, 1)`,
    ),
  );
}

async function setOwnerEnabled(ctx, ownerId, enabled) {
  await ctx.database.transaction(storyExecutionPolicies.init, (tx) =>
    tx.execute(
      sql`UPDATE fixture_owner SET enabled = ${enabled} WHERE owner_id = ${ownerId}`,
    ),
  );
}

function captureFor(ids) {
  return [
    CAPTURE_TAG,
    [ids.ownerId, ids.campaignId, ids.operationId, ids.missionId, ids.sceneId],
    'opening',
    0,
    null,
    randomUUID(),
    1,
    'begin',
  ];
}

/** Admit n fresh operations (own owner each) and claim exactly their notices from the shared outbox topic. */
async function begin(ctx, n = 1, { beforeInit = null } = {}) {
  const ops = [];
  for (let i = 0; i < n; i += 1) {
    const ids = {
      ownerId: `owner-a3-${randomUUID()}`,
      campaignId: randomUUID(),
      operationId: randomUUID(),
      missionId: randomUUID(),
      sceneId: randomUUID(),
    };
    await seedOwner(ctx, ids.ownerId);
    const admitted = await ctx.admit(captureFor(ids));
    ctx.check('admitted fresh', admitted.replay === false);
    ops.push({ ...ids, notice: null, snapshot: null });
  }
  if (beforeInit !== null) await beforeInit(ops);
  const wanted = new Map(ops.map((o) => [o.operationId, o]));
  let remaining = wanted.size;
  for (let i = 0; i < CLAIM_BOUND && remaining > 0; i += 1) {
    const notice = await dispatchOf(ctx).claim();
    ctx.check('notice available', notice !== null);
    const op = wanted.get(notice.operationId);
    if (op === undefined || op.notice !== null) {
      // Not ours (or duplicate): push far out; never acknowledged or otherwise touched.
      await dispatchOf(ctx).defer(notice, NOTICE_DEFER_MS);
      continue;
    }
    op.notice = notice;
    remaining -= 1;
  }
  ctx.check('all notices claimed', remaining === 0);
  for (const op of ops) {
    op.snapshot = await ctx.withOperation(op.operationId, 'initialize', () =>
      dispatchOf(ctx).initialize(op.notice),
    );
  }
  return ops;
}

async function exec(ctx, op) {
  const rows = (await ctx.inspect(op.operationId)).story_execution;
  ctx.check('one execution row', rows.length === 1);
  return rows[0];
}

async function ownerPhase(ctx, op) {
  const rows = (await ctx.inspect(op.operationId)).fixture_operation;
  ctx.check('one owner operation row', rows.length === 1);
  return rows[0].phase;
}

async function effectCount(ctx, op) {
  const all = await ctx.inspect(op.operationId);
  return (
    all.story_execution_invocation.length + all.story_execution_delivery.length
  );
}

function observe(ctx, op, observation) {
  return ctx.withOperation(op.operationId, 'recordObservation', () =>
    dispatchOf(ctx).recordObservation(observation),
  );
}

const absent = (snapshot, kind = 'discover') => ({
  snapshot,
  kind,
  evidence: { kind: 'absent' },
});
const positive = (snapshot, runId, kind = 'discover') => ({
  snapshot,
  kind,
  evidence: { kind: 'positive', candidateRunId: runId },
});
const verifyRunning = (snapshot, runId) => ({
  snapshot,
  kind: 'verify',
  evidence: { kind: 'running', runId },
});

async function negativeFor(ctx, op, snapshot) {
  const out = await observe(ctx, op, absent(snapshot));
  ctx.check('issued negative', out.kind === 'negative');
  return out.negative;
}

function reserve(ctx, op, negative, notice) {
  return ctx.withOperation(op.operationId, 'reserveStart', () =>
    dispatchOf(ctx).reserveStart(negative, notice),
  );
}

/** Real reservation then shaped consumed send reporting a positive start with the chosen synthetic Run. */
async function reserveAndSendPositive(ctx, op, snapshot, runId) {
  const negative = await negativeFor(ctx, op, snapshot);
  const reservation = await reserve(ctx, op, negative, op.notice);
  ctx.check('reserved', reservation.kind === 'reserved');
  const sent = await reservation.permit.consume(async (issued) =>
    positive(issued, runId, 'start'),
  );
  ctx.check('send observed', sent.kind === 'observed');
  return sent.observation;
}

function gate(ctx, snapshot, runId, cross) {
  return ctx.sqlActivity(
    { snapshot, runId, method: 'gate', cross },
    {
      operationId: snapshot.scope.operationId,
      missionId: snapshot.scope.missionId,
    },
  );
}

function armUnknownCommit(ctx, op, policyName, ordinal) {
  return ctx.controller.arm({
    edge: 'after-commit',
    operationId: op.operationId,
    policyName: `story-execution.${policyName}`,
    ordinal,
    action: 'suppress-ack',
  });
}

function sameRow(ctx, a, b, label) {
  for (const k of [
    'version',
    'start_count',
    'reservation_id',
    'positive_seen',
    'candidate_run_id',
    'run_id',
    'phase',
    'reason',
  ]) {
    ctx.check(`${label}: ${k} unchanged`, a[k] === b[k]);
  }
}

// ---- scenarios ---------------------------------------------------------------------------------------

/** H04: only an issued Negative reserves; forged/copied/crossed/stale negatives mint no permit. */
async function issuedNegative(ctx) {
  const [a, b] = await begin(ctx, 2);
  const s0 = a.snapshot;
  const before = await exec(ctx, a);
  ctx.check('fresh row unreserved', before.start_count === 0);

  // Arbitrary current snapshot wrapped as a Negative, a copy, and a spread clone: all forged.
  const real = await negativeFor(ctx, a, s0);
  for (const [label, forged] of [
    ['arbitrary snapshot', { snapshot: s0 }],
    ['copied negative', { snapshot: real.snapshot }],
    ['cloned snapshot', { snapshot: { ...real.snapshot } }],
  ]) {
    ctx.check(
      `${label} refused`,
      (await refusalOf(reserve(ctx, a, forged, a.notice))) === 'permit-invalid',
    );
    sameRow(ctx, before, await exec(ctx, a), label);
  }

  // Crossed notice: a genuine negative of A presented with B's notice must not reserve (negative is spent).
  const crossedNegative = await negativeFor(ctx, a, s0);
  const crossed = await refusalOf(reserve(ctx, a, crossedNegative, b.notice));
  ctx.check(
    'crossed notice refused exactly invalid-input (before any reservation)',
    crossed === 'invalid-input',
  );
  sameRow(ctx, before, await exec(ctx, a), 'crossed notice');
  ctx.check(
    'crossed notice: B untouched',
    (await exec(ctx, b)).start_count === 0,
  );

  // Stale negative race: two genuine negatives from the same s0; first reserves, second must not.
  const first = await negativeFor(ctx, a, s0);
  const second = await negativeFor(ctx, a, s0);
  const reserved = await reserve(ctx, a, first, a.notice);
  ctx.check(
    'positive control: issued negative reserves',
    reserved.kind === 'reserved',
  );
  ctx.check('exactly one reservation', (await exec(ctx, a)).start_count === 1);
  const stale = await reserve(ctx, a, second, a.notice);
  ctx.check('stale negative gets no permit', stale.kind === 'stale');
  ctx.check('still one reservation', (await exec(ctx, a)).start_count === 1);
  // Spent negative cannot be reused.
  ctx.check(
    'spent negative refused',
    (await refusalOf(reserve(ctx, a, first, a.notice))) === 'permit-invalid',
  );
  ctx.check('no effects', (await effectCount(ctx, a)) === 0);
}

/** H02: native-matching positive at zero snapshot parks sticky unbound; no rearm, no bind, ACK once. */
async function zeroPositiveRace(ctx) {
  const [a, b] = await begin(ctx, 2);

  // (1) Zero snapshot and zero current row.
  const runA = randomUUID();
  const staleNegative = await negativeFor(ctx, a, a.snapshot);
  const parked = await observe(ctx, a, positive(a.snapshot, runA));
  ctx.check(
    'zero positive parks unreserved-native',
    parked.kind === 'handoff' &&
      parked.handoff.kind === 'parked' &&
      parked.handoff.reason === 'unreserved-native',
  );
  const rowA = await exec(ctx, a);
  ctx.check('parked sticky unbound', rowA.phase === 'parked');
  ctx.check('sticky positive kept', rowA.positive_seen === true);
  ctx.check('no Run bound', rowA.run_id === null && rowA.start_count === 0);
  ctx.check('owner held', (await ownerPhase(ctx, a)) !== 'admitted');
  const noRearm = await reserve(ctx, a, staleNegative, a.notice);
  ctx.check('stale negative cannot rearm after park', noRearm.kind === 'stale');
  sameRow(ctx, rowA, await exec(ctx, a), 'no rearm');
  // The permanently parked row is not an eligible dispatching bind: lockNative refuses it as provenance (the
  // reserved, dispatching case answers pending-binding in bindAndGate). Nothing may change across the call.
  const beforeGate = await exec(ctx, a);
  const effectsBeforeGate = await effectCount(ctx, a);
  const gateUnbound = await refusalOf(gate(ctx, parked.snapshot, runA, null));
  ctx.check(
    'parked unbound gate refused exactly provenance',
    gateUnbound === 'provenance',
  );
  sameRow(ctx, beforeGate, await exec(ctx, a), 'parked gate');
  ctx.check(
    'parked gate leaves effects unchanged',
    (await effectCount(ctx, a)) === effectsBeforeGate,
  );
  ctx.check('no effects', (await effectCount(ctx, a)) === 0);
  // Committed park then current-lease ACK once; the repeated ACK is stale (0 rows).
  ctx.check(
    'parked ACK acknowledged',
    (await dispatchOf(ctx).acknowledge(parked.snapshot, a.notice)) ===
      'acknowledged',
  );
  ctx.check(
    'repeat ACK stale',
    (await dispatchOf(ctx).acknowledge(parked.snapshot, a.notice)) === 'stale',
  );

  // (2) Stale zero-snapshot positive racing a fresh reservation: still parks, never binds.
  const runB = randomUUID();
  const negB = await negativeFor(ctx, b, b.snapshot);
  const reservation = await reserve(ctx, b, negB, b.notice);
  ctx.check(
    'positive control: reservation committed',
    reservation.kind === 'reserved',
  );
  ctx.check('one reservation', (await exec(ctx, b)).start_count === 1);
  const racing = await observe(ctx, b, positive(b.snapshot, runB));
  ctx.check(
    'stale zero positive parks despite fresh reservation',
    racing.kind === 'handoff' &&
      racing.handoff.kind === 'parked' &&
      racing.handoff.reason === 'unreserved-native',
  );
  const rowB = await exec(ctx, b);
  ctx.check(
    'race: unbound, reservation kept, no reset',
    rowB.run_id === null && rowB.start_count === 1 && rowB.phase === 'parked',
  );
  // Late send of the reserved permit cannot bind it afterwards.
  const late = await reservation.permit.consume(async (issued) =>
    positive(issued, runB, 'start'),
  );
  if (late.kind === 'observed') {
    const out = await observe(ctx, b, late.observation);
    ctx.check(
      'late send observation never binds',
      out.kind !== 'handoff' || out.handoff.kind === 'parked',
    );
  }
  const afterLate = await exec(ctx, b);
  ctx.check('late send leaves row unbound', afterLate.run_id === null);
  ctx.check('no effects (race)', (await effectCount(ctx, b)) === 0);
}

/** Reserve, sticky positive, pending then bound gate, replay and ACK on one dispatch instance. */
async function bindAndGate(ctx) {
  const [a] = await begin(ctx, 1);
  const run = randomUUID();
  const observation = await reserveAndSendPositive(ctx, a, a.snapshot, run);
  const verifying = await observe(ctx, a, observation);
  ctx.check(
    'sticky positive with candidate verifies',
    verifying.kind === 'verify',
  );
  const sv = verifying.snapshot;
  const rowV = await exec(ctx, a);
  ctx.check(
    'sticky evidence committed before bind',
    rowV.positive_seen === true &&
      rowV.candidate_run_id === run &&
      rowV.run_id === null &&
      rowV.start_count === 1,
  );

  // Pending gate: matching candidate Run but unbound refuses, authorizes nothing.
  const pending = await refusalOf(gate(ctx, sv, run, null));
  ctx.check('pending gate refused', pending === 'pending-binding');
  sameRow(ctx, rowV, await exec(ctx, a), 'pending gate');

  // Absent never clears a sticky positive.
  const sticky = await observe(ctx, a, absent(sv));
  ctx.check(
    'absent after positive does not mint a negative',
    sticky.kind === 'verify',
  );
  sameRow(ctx, rowV, await exec(ctx, a), 'sticky absent');

  // Exact verify binds once.
  const bound = await observe(ctx, a, verifyRunning(sv, run));
  ctx.check(
    'verify binds exact Run',
    bound.kind === 'handoff' &&
      bound.handoff.kind === 'bound' &&
      bound.handoff.runId === run,
  );
  const rowB = await exec(ctx, a);
  ctx.check(
    'bound row',
    rowB.run_id === run && rowB.phase === 'executing' && rowB.start_count === 1,
  );
  ctx.check('owner left admitted', (await ownerPhase(ctx, a)) !== 'admitted');

  // Bound gate: exact origin authorizes (positive control); each single-field crossing refuses provenance.
  const ref = await gate(ctx, bound.snapshot, run, null);
  ctx.check(
    'bound gate authorizes exact origin',
    ref.operationId === a.operationId && ref.missionId === a.missionId,
  );
  for (const cross of CROSS_FIELDS) {
    ctx.check(
      `gate crossing ${cross} refused`,
      (await refusalOf(gate(ctx, bound.snapshot, run, cross))) === 'provenance',
    );
  }
  sameRow(ctx, rowB, await exec(ctx, a), 'gate crossings');
  ctx.check('no effects from gate', (await effectCount(ctx, a)) === 0);

  // Same evidence again: no version increment; different Run never overwrites the bound row.
  const replay = await observe(ctx, a, verifyRunning(sv, run));
  ctx.check('same evidence replays bound', replay.kind === 'handoff');
  sameRow(ctx, rowB, await exec(ctx, a), 'replay');
  const otherRun = await observe(ctx, a, verifyRunning(sv, randomUUID()));
  ctx.check('different Run is stale', otherRun.kind === 'stale');
  sameRow(ctx, rowB, await exec(ctx, a), 'different Run');

  // Current-lease ACK once after committed bind; stale thereafter.
  ctx.check(
    'bound ACK acknowledged',
    (await dispatchOf(ctx).acknowledge(bound.snapshot, a.notice)) ===
      'acknowledged',
  );
  ctx.check(
    'repeat ACK stale',
    (await dispatchOf(ctx).acknowledge(bound.snapshot, a.notice)) === 'stale',
  );
}

/** Wrong Run / terminal verification park, are sticky, and are never bindable. */
async function verifyParks(ctx) {
  for (const [label, evidence, reason] of [
    [
      'wrong Run',
      () => ({ kind: 'running', runId: randomUUID() }),
      'native-mismatch',
    ],
    [
      'mismatch',
      () => ({ kind: 'mismatch', candidateRunId: null }),
      'native-mismatch',
    ],
    [
      'terminal',
      (run) => ({ kind: 'terminal', runId: run }),
      'native-terminal',
    ],
  ]) {
    const [a] = await begin(ctx, 1);
    const run = randomUUID();
    const verifying = await observe(
      ctx,
      a,
      await reserveAndSendPositive(ctx, a, a.snapshot, run),
    );
    ctx.check(`${label}: verifies first`, verifying.kind === 'verify');
    const out = await observe(ctx, a, {
      snapshot: verifying.snapshot,
      kind: 'verify',
      evidence: evidence(run),
    });
    ctx.check(
      `${label}: parks ${reason}`,
      out.kind === 'handoff' &&
        out.handoff.kind === 'parked' &&
        out.handoff.reason === reason,
    );
    const row = await exec(ctx, a);
    ctx.check(
      `${label}: unbound`,
      row.run_id === null && row.phase === 'parked',
    );
    // Stale running evidence for the exact candidate cannot revive or rebind a sticky park.
    const stale = await observe(ctx, a, verifyRunning(verifying.snapshot, run));
    ctx.check(
      `${label}: stale running does not bind`,
      stale.kind !== 'handoff' || stale.handoff.kind === 'parked',
    );
    sameRow(ctx, row, await exec(ctx, a), `${label} sticky`);
    ctx.check(`${label}: no effects`, (await effectCount(ctx, a)) === 0);
  }
}

/** Unknown commits via real post-commit suppression: reservation, positive, bind. */
async function unknownCommits(ctx) {
  // (a) Unknown reservation commit: no capability, no recreated send permit, exact Run still reconciles.
  {
    const [a] = await begin(ctx, 1);
    const run = randomUUID();
    const negative = await negativeFor(ctx, a, a.snapshot);
    const armed = armUnknownCommit(
      ctx,
      a,
      'reserve-start',
      RESERVE_COMMIT_ORDINAL,
    );
    ctx.check(
      'unknown reservation commit surfaces as genuine commit-unknown transaction error',
      await commitUnknown(reserve(ctx, a, negative, a.notice)),
    );
    await armed.arrived;
    const row = await exec(ctx, a);
    ctx.check('reservation actually committed once', row.start_count === 1);
    ctx.check(
      'lost caller acknowledgement left negative spent',
      (await refusalOf(reserve(ctx, a, negative, a.notice))) ===
        'permit-invalid',
    );
    const fresh = await dispatchOf(ctx).snapshot(a.operationId);
    ctx.check('fresh snapshot sees committed count', fresh.count === 1);
    const again = await negativeFor(ctx, a, fresh);
    const recreated = await reserve(ctx, a, again, a.notice);
    ctx.check(
      'ambiguous commit cannot recreate a send permit',
      recreated.kind === 'wait',
    );
    ctx.check('count not advanced', (await exec(ctx, a)).start_count === 1);
    // Prior committed reservation + lost ACK: fresh relay state reconciles the exact Run.
    const verifying = await observe(ctx, a, positive(fresh, run));
    ctx.check(
      'positive reconciles from committed reservation',
      verifying.kind === 'verify',
    );
    const bound = await observe(ctx, a, verifyRunning(verifying.snapshot, run));
    ctx.check(
      'exact Run bound without a second reservation',
      bound.kind === 'handoff' &&
        bound.handoff.kind === 'bound' &&
        (await exec(ctx, a)).start_count === 1,
    );
  }

  // (b) Unknown sticky-positive commit: durable before exact verify; absent cannot clear it.
  {
    const [a] = await begin(ctx, 1);
    const run = randomUUID();
    const negative = await negativeFor(ctx, a, a.snapshot);
    const reservation = await reserve(ctx, a, negative, a.notice);
    ctx.check('reserved', reservation.kind === 'reserved');
    const sent = await reservation.permit.consume(async (issued) =>
      positive(issued, run, 'start'),
    );
    const armed = armUnknownCommit(ctx, a, 'observe', 1);
    ctx.check(
      'unknown positive commit surfaces as genuine commit-unknown transaction error',
      await commitUnknown(observe(ctx, a, sent.observation)),
    );
    await armed.arrived;
    const row = await exec(ctx, a);
    ctx.check(
      'sticky positive committed before exact verify',
      row.positive_seen === true &&
        row.candidate_run_id === run &&
        row.run_id === null,
    );
    const fresh = await dispatchOf(ctx).snapshot(a.operationId);
    const kept = await observe(ctx, a, absent(fresh));
    ctx.check(
      'absent cannot clear committed sticky positive',
      kept.kind === 'verify',
    );
    const bound = await observe(ctx, a, verifyRunning(kept.snapshot, run));
    ctx.check(
      'verify then binds',
      bound.kind === 'handoff' && bound.handoff.kind === 'bound',
    );
  }

  // (c) Unknown bind commit: bound row is durable; same-Run replay is read-only and exact.
  {
    const [a] = await begin(ctx, 1);
    const run = randomUUID();
    const verifying = await observe(
      ctx,
      a,
      await reserveAndSendPositive(ctx, a, a.snapshot, run),
    );
    ctx.check('verifies', verifying.kind === 'verify');
    const armed = armUnknownCommit(ctx, a, 'observe', 1);
    ctx.check(
      'unknown bind commit surfaces as genuine commit-unknown transaction error',
      await commitUnknown(
        observe(ctx, a, verifyRunning(verifying.snapshot, run)),
      ),
    );
    await armed.arrived;
    const row = await exec(ctx, a);
    ctx.check(
      'bind actually committed',
      row.run_id === run && row.phase === 'executing',
    );
    ctx.check(
      'owner left admitted with bind',
      (await ownerPhase(ctx, a)) !== 'admitted',
    );
    const replay = await observe(
      ctx,
      a,
      verifyRunning(verifying.snapshot, run),
    );
    ctx.check(
      'same-Run replay reconciles bound',
      replay.kind === 'handoff' && replay.handoff.kind === 'bound',
    );
    sameRow(ctx, row, await exec(ctx, a), 'bind replay');
    const fresh = await dispatchOf(ctx).snapshot(a.operationId);
    const ref = await gate(ctx, fresh, run, null);
    ctx.check('bound gate on same instance', ref.operationId === a.operationId);
    ctx.check('no effects', (await effectCount(ctx, a)) === 0);
  }
}

/** Revoked/inactive owner before init and mid-dispatch; unknown scope is never acknowledged. */
async function inactiveParkAndAck(ctx) {
  // (a) Inactive before init: initialize parks authority-revoked; handoff parked; ACK once.
  {
    const [a] = await begin(ctx, 1, {
      beforeInit: async ([op]) => setOwnerEnabled(ctx, op.ownerId, false),
    });
    ctx.check(
      'inactive owner parks at init',
      a.snapshot.phase === 'parked' &&
        a.snapshot.reason === 'authority-revoked',
    );
    const row = await exec(ctx, a);
    ctx.check(
      'inactive: unbound, no reservation',
      row.run_id === null && row.start_count === 0,
    );
    ctx.check(
      'inactive: owner held',
      (await ownerPhase(ctx, a)) !== 'admitted',
    );
    const refusal = await refusalOf(gate(ctx, a.snapshot, randomUUID(), null));
    ctx.check(
      'inactive: gate refuses exactly provenance',
      refusal === 'provenance',
    );
    ctx.check(
      'inactive: parked ACK acknowledged',
      (await dispatchOf(ctx).acknowledge(a.snapshot, a.notice)) ===
        'acknowledged',
    );
    ctx.check(
      'inactive: repeat ACK stale',
      (await dispatchOf(ctx).acknowledge(a.snapshot, a.notice)) === 'stale',
    );
  }

  // (b) Active at init, revoked mid-dispatch: no permit; not handed off, so no ACK and the row stays unbound.
  {
    const [a, b] = await begin(ctx, 2);
    const negative = await negativeFor(ctx, a, a.snapshot);
    await setOwnerEnabled(ctx, a.ownerId, false);
    const out = await reserve(ctx, a, negative, a.notice);
    ctx.check('revoked mid-dispatch: no permit', out.kind !== 'reserved');
    ctx.check(
      'revoked mid-dispatch: no reservation',
      (await exec(ctx, a)).start_count === 0,
    );
    ctx.check(
      'unparked dispatching row is not handed off',
      (await dispatchOf(ctx).acknowledge(a.snapshot, a.notice)) ===
        'not-handed-off',
    );
    // Unknown/corrupt scope: a notice of another operation or a malformed one is refused, never acknowledged.
    ctx.check(
      'crossed notice ACK refused',
      (await refusalOf(dispatchOf(ctx).acknowledge(a.snapshot, b.notice))) ===
        'invalid-input',
    );
    ctx.check(
      'malformed notice ACK refused',
      (await refusalOf(
        dispatchOf(ctx).acknowledge(a.snapshot, {
          ...a.notice,
          operationId: 'not-a-local-id',
        }),
      )) === 'invalid-input',
    );
    ctx.check(
      'B unaffected and still unreserved',
      (await exec(ctx, b)).start_count === 0,
    );
    // Positive control: the active owner's own negative still reserves.
    const negB = await negativeFor(ctx, b, b.snapshot);
    ctx.check(
      'positive control: active owner reserves',
      (await reserve(ctx, b, negB, b.notice)).kind === 'reserved',
    );
  }
}

const SCENARIOS = Object.freeze([
  ['issued-negative', issuedNegative],
  ['zero-positive-race', zeroPositiveRace],
  ['bind-and-gate', bindAndGate],
  ['verify-parks', verifyParks],
  ['unknown-commits', unknownCommits],
  ['inactive-park-and-ack', inactiveParkAndAck],
]);

export async function run(ctx) {
  ctx.check('sql suite', ctx.suite === 'sql');
  ctx.check(
    'sql route exposed',
    ctx.sqlRoute !== null && ctx.sqlActivity !== null,
  );
  ctx.check(
    'single custody dispatch instance',
    typeof ctx.custody?.dispatch === 'object',
  );
  for (const [name, scenario] of SCENARIOS) {
    ctx.signal?.throwIfAborted?.();
    await scenario(ctx);
    ctx.check(`${name} complete`, true);
  }
  ctx.controller.assertConsumed();
}
