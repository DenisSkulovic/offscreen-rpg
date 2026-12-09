// Native focused case for USG-D01-02 (U2-G02): recovery of a stray no-effect observation on a
// released attempt. Run natively once (2026-12-05) on an owned, fresh, disposable PostgreSQL 17.11
// primary: 18/18 (see the packet PROOF receipt). Serial; no provider network, SDK or credential.
// Self-contained: local helpers only (adapted from custody.integration.ts, not hoisted).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test, type TestContext } from 'node:test';
import { executeAdminCommand } from '../../src/admin.js';
import { authorizeDispatch } from '../../src/dispatch.js';
import { openOperation, reserveAttempt } from '../../src/operations.js';
import { observeAttempt } from '../../src/settlement.js';
import {
  FakeSender,
  OPERATOR_ID,
  admissionFor,
  attemptInputs,
  correlationOf,
  createAuthority,
  createAuthoritySchema,
  evidenceSource,
  observationFor,
  operatorAuthority,
  setupWorld,
  sha,
  type AttemptInputs,
  type Authority,
  type ObservationOptions,
  type World,
} from '../fixtures/authority.js';
import {
  FX_OPERATOR,
  FX_RUNTIME,
  MIGRATOR,
  connectAdmin,
  provision,
  withClient,
  type FixtureAdmin,
  type Profile,
} from '../fixtures/postgres.js';

let admin: FixtureAdmin;
const realFetch = globalThis.fetch;

before(async () => {
  // No external HTTP anywhere in this suite.
  globalThis.fetch = (() => {
    throw new Error('fetch is forbidden in the released-hold-recovery suite');
  }) as typeof fetch;
  admin = await connectAdmin();
});
after(async () => {
  globalThis.fetch = realFetch;
  await admin?.close();
});

type D = ReturnType<Profile['open']>['db'];
interface Env {
  p: Profile;
  rt: D;
  op: D;
  auth: Authority;
  sender: FakeSender;
}
interface Att {
  attemptId: string;
  inputs: AttemptInputs;
  adm: ReturnType<typeof admissionFor>;
}

const field = (r: object, key: string): string => {
  const v = (r as Record<string, unknown>)[key];
  assert.equal(typeof v, 'string', `missing ${key} in ${JSON.stringify(r)}`);
  return v as string;
};
async function rows<T = Record<string, unknown>>(
  p: Profile,
  text: string,
  values: unknown[] = [],
): Promise<T[]> {
  return withClient(
    p.urlOf(MIGRATOR),
    async (c) => (await c.query(text, values)).rows as T[],
  );
}
const cmd = (c: Record<string, unknown>) => ({
  operatorId: OPERATOR_ID,
  reason: 'fixture',
  evidenceDigest: sha(randomUUID()),
  commandId: randomUUID(),
  ...c,
});
const run = (env: Env, c: Record<string, unknown>) =>
  executeAdminCommand(env.op, operatorAuthority, c);
const denied = (reason: string) => ({ status: 'denied', reason });

async function laneRow(p: Profile, laneId: string) {
  return (
    await rows<{ revision: string; mode: string; resume: string }>(
      p,
      `SELECT revision::text, mode, last_resume_revision::text AS resume FROM usage_lane WHERE id = $1`,
      [laneId],
    )
  )[0]!;
}
async function attemptState(p: Profile, id: string) {
  return (
    await rows<{
      state: string;
      provider_effect_id: string | null;
      actual_usd: string | null;
    }>(
      p,
      `SELECT state, provider_effect_id, actual_usd::text FROM usage_attempt WHERE id = $1`,
      [id],
    )
  )[0]!;
}
async function incidents(p: Profile, attemptId: string) {
  return rows<{ id: string; reason: string }>(
    p,
    `SELECT o.id, m->>'value' AS reason FROM usage_observation o, jsonb_array_elements(o.evidence->'measurements') m WHERE o.attempt_id = $1 AND o.requires_hold AND m->>'name' = 'hold_reason' ORDER BY o.observed_at, o.id`,
    [attemptId],
  );
}
async function actionCount(p: Profile, incidentId: string): Promise<number> {
  return (
    await rows<{ n: number }>(
      p,
      `SELECT count(*)::int n FROM usage_admin_action WHERE kind = 'acknowledge_incident' AND incident_id = $1`,
      [incidentId],
    )
  )[0]!.n;
}
/** Whole-row readback of everything an acknowledgement or resume must not touch. */
async function snapshot(env: Env, w: World) {
  const { p } = env;
  const q = async (text: string, values: unknown[] = []) =>
    (await rows<{ j: unknown }>(p, text, values)).map((r) => r.j);
  return {
    attempts: await q(
      `SELECT to_jsonb(a) j FROM usage_attempt a WHERE a.lane_id = $1 ORDER BY a.id`,
      [w.laneId],
    ),
    operations: await q(
      `SELECT to_jsonb(o) j FROM usage_operation o ORDER BY o.id`,
    ),
    observations: (
      await rows<{ n: number }>(
        p,
        `SELECT count(*)::int n FROM usage_observation`,
      )
    )[0]!.n,
    permits: (
      await rows<{ n: number }>(
        p,
        `SELECT count(*)::int n FROM usage_attempt WHERE dispatch_committed_at IS NOT NULL`,
      )
    )[0]!.n,
    lane: await laneRow(p, w.laneId),
    dispatches: env.sender.count,
  };
}
/** Zero dispatch, permit, attempt and expense change; optionally lane revision/mode frozen. */
async function frozen<T>(
  env: Env,
  w: World,
  laneToo: boolean,
  fn: () => Promise<T>,
): Promise<T> {
  const before = await snapshot(env, w);
  const out = await fn();
  const after = await snapshot(env, w);
  assert.deepEqual(after.attempts, before.attempts, 'attempt rows unchanged');
  assert.deepEqual(after.operations, before.operations, 'no expense change');
  assert.equal(after.observations, before.observations);
  assert.equal(after.permits, before.permits, 'zero permit change');
  assert.equal(after.dispatches, before.dispatches, 'zero dispatch');
  if (laneToo) {
    assert.deepEqual(after.lane, before.lane, 'lane unchanged');
  }
  return out;
}

/* ---------- Builders ---------- */

let counter = 0;
const fresh = (env: Env) =>
  setupWorld(env.p, env.op, {
    platformLifetime: '100000000000',
    accountLifetime: '50000000000',
  });

async function reserved(env: Env, w: World, label: string): Promise<Att> {
  counter += 1;
  const adm = admissionFor(w, `${label}-${counter}`, '500000');
  const opened = await openOperation(env.rt, env.auth, adm);
  assert.ok(
    opened.status === 'opened' || opened.status === 'sameOperation',
    JSON.stringify(opened),
  );
  const inputs = attemptInputs(adm, opened.operationId, 1, '100000');
  const r = await reserveAttempt(
    env.rt,
    env.auth,
    opened.operationId,
    inputs.binding,
    inputs.quote,
  );
  assert.equal(r.status, 'reserved', JSON.stringify(r));
  return { attemptId: field(r, 'attemptId'), inputs, adm };
}
const observe = (env: Env, a: Att, o: Parameters<typeof observationFor>[1]) =>
  observeAttempt(
    env.rt,
    evidenceSource,
    a.attemptId,
    correlationOf(a.inputs.binding),
    observationFor(a.inputs.binding, o),
  );
async function release(env: Env, a: Att): Promise<void> {
  const r = await observe(env, a, {
    kind: 'release_reserved',
    amount: null,
    effectId: null,
  });
  assert.equal(r.status, 'applied', JSON.stringify(r));
  assert.equal((await attemptState(env.p, a.attemptId)).state, 'released');
}
async function released(env: Env, w: World, label: string): Promise<Att> {
  const a = await reserved(env, w, label);
  await release(env, a);
  return a;
}
/** open + reserve + authorize: pending exposure that stays on the lane. */
async function committed(env: Env, w: World, label: string): Promise<Att> {
  const a = await reserved(env, w, label);
  const r = await authorizeDispatch(
    env.rt,
    env.auth,
    a.attemptId,
    a.inputs.binding,
    new AbortController().signal,
    new Date(Date.now() + 60_000).toISOString(),
  );
  assert.equal(r.status, 'authorized', JSON.stringify(r));
  return a;
}

/** Injects one observation and returns the single new incident it created. */
async function inject(
  env: Env,
  a: Att,
  o: Omit<ObservationOptions, 'amount' | 'effectId'> & {
    amount?: string | null;
    effectId?: string | null;
  },
  reason: string,
): Promise<string> {
  const known = new Set((await incidents(env.p, a.attemptId)).map((i) => i.id));
  const r = await observe(env, a, {
    kind: 'known_noncharge',
    final: false,
    amount: null,
    effectId: null,
    ...o,
  });
  assert.equal(r.status, 'conflict', JSON.stringify(r));
  const added = (await incidents(env.p, a.attemptId)).filter(
    (i) => !known.has(i.id),
  );
  assert.equal(added.length, 1, JSON.stringify(added));
  assert.equal(added[0]!.reason, reason);
  return added[0]!.id;
}
const strayClean = (env: Env, a: Att, tag: string) =>
  inject(env, a, { tag }, 'state_mismatch');
/** A conflict observation: plain row plus a reported_conflict hold (works on any state). */
const conflictOn = (env: Env, a: Att, tag: string) =>
  inject(env, a, { kind: 'conflict', tag }, 'reported_conflict');

/* ---------- Commands and the assertions shared by every row ---------- */

const ackCmd = async (
  env: Env,
  w: World,
  a: Att,
  incidentId: string,
  over: Record<string, unknown> = {},
) =>
  cmd({
    kind: 'acknowledge_incident',
    laneId: w.laneId,
    attemptId: a.attemptId,
    incidentId,
    expectedRevision: (await laneRow(env.p, w.laneId)).revision,
    ...over,
  });
async function ackApplied(env: Env, w: World, a: Att, incidentId: string) {
  assert.equal(await actionCount(env.p, incidentId), 0);
  const c = await ackCmd(env, w, a, incidentId);
  const r = await frozen(env, w, true, () => run(env, c));
  assert.equal(r.status, 'applied', JSON.stringify(r));
  assert.equal(
    await actionCount(env.p, incidentId),
    1,
    'exactly one usage_admin_action row',
  );
}
async function ackRefused(
  env: Env,
  w: World,
  a: Att,
  incidentId: string,
  reason = 'custody_incompatible',
) {
  const c = await ackCmd(env, w, a, incidentId);
  const r = await frozen(env, w, true, () => run(env, c));
  assert.deepEqual(r, denied(reason));
  assert.equal(await actionCount(env.p, incidentId), 0, 'no action row');
}
async function resumeRefused(
  env: Env,
  w: World,
  reason = 'unacknowledged_hold',
) {
  const lane = await laneRow(env.p, w.laneId);
  const r = await frozen(env, w, true, () =>
    run(
      env,
      cmd({
        kind: 'resume_lane',
        laneId: w.laneId,
        expectedRevision: lane.revision,
      }),
    ),
  );
  assert.deepEqual(r, denied(reason));
}
/** Resume is its own command with the correct expectedRevision; it is the only mover of the lane. */
async function resumeApplied(env: Env, w: World) {
  const lane = await laneRow(env.p, w.laneId);
  const r = await frozen(env, w, false, () =>
    run(
      env,
      cmd({
        kind: 'resume_lane',
        laneId: w.laneId,
        expectedRevision: lane.revision,
      }),
    ),
  );
  assert.equal(r.status, 'applied', JSON.stringify(r));
  const after = await laneRow(env.p, w.laneId);
  assert.equal(BigInt(after.revision), BigInt(lane.revision) + 1n);
  assert.equal(after.resume, after.revision);
  assert.equal(after.mode, 'synthetic_only');
}

/**
 * Each row runs in its own provisioned profile and lane: a hold on one lane blocks another
 * row's resume and the fixture lane identity is constant, so rows never share a profile.
 * Rows are sequential and the profile database name is fixed, so cleanup finishes before the next.
 */
let totalDispatches = 0;
async function withProfile(fn: (env: Env) => Promise<void>): Promise<void> {
  const p = await provision(admin, 'dev');
  const sender = new FakeSender();
  try {
    await p.migrate();
    await createAuthoritySchema(p);
    await p.grantSynthetic();
    const env: Env = {
      p,
      rt: p.open(FX_RUNTIME, 'fx-rt-a', 4).db,
      op: p.open(FX_OPERATOR, 'fx-op', 4).db,
      auth: createAuthority(),
      sender,
    };
    await fn(env);
  } finally {
    totalDispatches += sender.count;
    await p.cleanup();
  }
}

test('released-hold recovery: state_mismatch acknowledgement on a released attempt', async (t: TestContext) => {
  await t.test('positive: ack applies, resume is a separate command', () =>
    withProfile(async (env) => {
      const { p } = env;
      const w = await fresh(env);
      const a = await released(env, w, 'pos');
      const inc = await strayClean(env, a, 'x');
      const lane = await laneRow(p, w.laneId);
      await resumeRefused(env, w);
      await ackApplied(env, w, a, inc);
      assert.deepEqual(
        await laneRow(p, w.laneId),
        lane,
        'ack never resumes: revision and mode unchanged',
      );
      assert.equal((await attemptState(p, a.attemptId)).state, 'released');
      await resumeApplied(env, w);
    }),
  );

  await t.test(
    'reserved-then-released: refused while reserved, acknowledgeable after release',
    () =>
      withProfile(async (env) => {
        const w = await fresh(env);
        const a = await reserved(env, w, 'rr');
        const inc = await strayClean(env, a, 'while-reserved');
        await ackRefused(env, w, a, inc);
        await resumeRefused(env, w);
        await release(env, a);
        await ackApplied(env, w, a, inc);
        await resumeApplied(env, w);
      }),
  );

  await t.test(
    'reported_conflict incident is refused by its own reason branch',
    () =>
      withProfile(async (env) => {
        const w = await fresh(env);
        const a = await released(env, w, 'rc');
        const inc = await conflictOn(env, a, 'c');
        await ackRefused(env, w, a, inc);
        await resumeRefused(env, w);
      }),
  );

  await t.test(
    'state_mismatch with a sibling conflict observation (conflict after, conflict before)',
    () =>
      withProfile(async (env) => {
        const w = await fresh(env);
        // Every attempt is opened before the first hold: a hold fences new operations.
        const a = await released(env, w, 'sib-after');
        const b = await released(env, w, 'sib-before');
        const s = await strayClean(env, a, 's');
        const c = await conflictOn(env, a, 'c');
        await ackRefused(env, w, a, s);
        await ackRefused(env, w, a, c);
        await resumeRefused(env, w);
        const c2 = await conflictOn(env, b, 'c2');
        const s2 = await strayClean(env, b, 's2');
        await ackRefused(env, w, b, s2);
        await ackRefused(env, w, b, c2);
        await resumeRefused(env, w);
      }),
  );

  await t.test(
    'amount-bearing same-attempt stray refuses the otherwise clean incident',
    () =>
      withProfile(async (env) => {
        const w = await fresh(env);
        const a = await released(env, w, 'amt');
        const clean = await strayClean(env, a, 'clean');
        const amount = await inject(
          env,
          a,
          { kind: 'partial', amount: '0.000001', tag: 'amount' },
          'state_mismatch',
        );
        await ackRefused(env, w, a, clean);
        await ackRefused(env, w, a, amount);
        await resumeRefused(env, w);
      }),
  );

  await t.test(
    'mixed siblings: clean partial plus an amount-bearing one is refused',
    () =>
      withProfile(async (env) => {
        const w = await fresh(env);
        const a = await released(env, w, 'mix');
        const first = await inject(
          env,
          a,
          { kind: 'partial', tag: 'p1' },
          'state_mismatch',
        );
        const second = await inject(
          env,
          a,
          { kind: 'uncertain', tag: 'u2' },
          'state_mismatch',
        );
        const third = await inject(
          env,
          a,
          { kind: 'partial', amount: '0.000002', tag: 'p3' },
          'state_mismatch',
        );
        for (const id of [first, second, third]) {
          await ackRefused(env, w, a, id);
        }
        await resumeRefused(env, w);
      }),
  );

  await t.test(
    'final_charge on a released attempt: valid, null and malformed amounts are refused',
    () =>
      withProfile(async (env) => {
        const { p } = env;
        const w = await fresh(env);
        const cases = [
          ['valid', '0.000001'],
          ['null', null],
          ['malformed', 'not-a-number'],
        ] as const;
        // Every attempt is opened before the first hold: a hold fences new operations.
        const made: Att[] = [];
        for (const [label] of cases) {
          made.push(await released(env, w, `fc-${label}`));
        }
        for (const [i, [label, amount]] of cases.entries()) {
          const a = made[i]!;
          const inc = await inject(
            env,
            a,
            { kind: 'final_charge', final: true, amount, tag: label },
            'state_mismatch',
          );
          assert.equal((await attemptState(p, a.attemptId)).actual_usd, null);
          await ackRefused(env, w, a, inc);
        }
        await resumeRefused(env, w);
      }),
  );

  await t.test(
    'effect-bearing stray is refused; the attempt keeps a null effect id',
    () =>
      withProfile(async (env) => {
        const { p } = env;
        const w = await fresh(env);
        const a = await released(env, w, 'eff');
        const inc = await inject(
          env,
          a,
          { kind: 'partial', effectId: `eff-${randomUUID()}`, tag: 'eff' },
          'state_mismatch',
        );
        assert.equal(
          (await attemptState(p, a.attemptId)).provider_effect_id,
          null,
        );
        await ackRefused(env, w, a, inc);
        await resumeRefused(env, w);
      }),
  );

  await t.test(
    'unresolved exposure on the lane still refuses resume after a valid ack',
    () =>
      withProfile(async (env) => {
        const { p } = env;
        const w = await fresh(env);
        // Open and release the attempt first: the lane refuses new operations once a dispatch is unresolved.
        const a = await released(env, w, 'exp');
        const pending = await committed(env, w, 'pending');
        const inc = await strayClean(env, a, 'x');
        await ackApplied(env, w, a, inc);
        assert.equal(
          (await attemptState(p, pending.attemptId)).state,
          'dispatch_committed',
        );
        await resumeRefused(env, w, 'unresolved_effect');
      }),
  );

  await t.test(
    'ack of another incident or attempt id is incident_missing',
    () =>
      withProfile(async (env) => {
        const { p } = env;
        const w = await fresh(env);
        const a = await released(env, w, 'm-a');
        const b = await released(env, w, 'm-b');
        const ia = await strayClean(env, a, 'a');
        const ib = await strayClean(env, b, 'b');
        const unknown = randomUUID();
        const r1 = await frozen(env, w, true, async () =>
          run(env, await ackCmd(env, w, a, unknown)),
        );
        assert.deepEqual(r1, denied('incident_missing'));
        // The other attempt's incident under this attempt id, and the reverse.
        const r2 = await frozen(env, w, true, async () =>
          run(env, await ackCmd(env, w, a, ib)),
        );
        assert.deepEqual(r2, denied('incident_missing'));
        const r3 = await frozen(env, w, true, async () =>
          run(env, await ackCmd(env, w, b, ia)),
        );
        assert.deepEqual(r3, denied('incident_missing'));
        // A nonexistent attempt id is a distinct, equally refused outcome.
        const r4 = await frozen(env, w, true, async () =>
          run(env, await ackCmd(env, w, a, ia, { attemptId: randomUUID() })),
        );
        assert.deepEqual(r4, denied('attempt_missing'));
        assert.equal(await actionCount(p, ia), 0);
        assert.equal(await actionCount(p, ib), 0);
      }),
  );

  await t.test(
    'repeated ack: same command id replays, a new id conflicts, one action row',
    () =>
      withProfile(async (env) => {
        const { p } = env;
        const w = await fresh(env);
        const a = await released(env, w, 'rep');
        const inc = await strayClean(env, a, 'x');
        const c = await ackCmd(env, w, a, inc);
        assert.equal((await run(env, c)).status, 'applied');
        const lane = await laneRow(p, w.laneId);
        const same = await frozen(env, w, true, () => run(env, c));
        assert.equal(same.status, 'sameCommand');
        const again = await frozen(env, w, true, () =>
          run(env, { ...c, commandId: randomUUID() }),
        );
        assert.equal(again.status, 'conflict');
        assert.deepEqual(await laneRow(p, w.laneId), lane);
        assert.equal(await actionCount(p, inc), 1);
      }),
  );

  await t.test(
    'concurrent ack race: one wins, one conflict, one action row',
    () =>
      withProfile(async (env) => {
        const { p } = env;
        const w = await fresh(env);
        const a = await released(env, w, 'race');
        const inc = await strayClean(env, a, 'x');
        const c1 = await ackCmd(env, w, a, inc);
        const c2 = await ackCmd(env, w, a, inc);
        const out = await frozen(env, w, true, () =>
          Promise.all([run(env, c1), run(env, c2)]),
        );
        assert.deepEqual(out.map((r) => r.status).sort(), [
          'applied',
          'conflict',
        ]);
        assert.equal(await actionCount(p, inc), 1);
        await resumeApplied(env, w);
      }),
  );

  await t.test(
    'independent hold, variant A: a second distinct stray on the same attempt blocks only resume',
    () =>
      withProfile(async (env) => {
        const { p } = env;
        const w = await fresh(env);
        const a = await released(env, w, 'va');
        const first = await strayClean(env, a, 'one');
        // A replay of the same evidence is an idempotent no-op and makes no second incident.
        const replay = await observe(env, a, {
          kind: 'known_noncharge',
          final: false,
          amount: null,
          effectId: null,
          tag: 'one',
        });
        assert.equal(replay.status, 'applied');
        assert.equal((await incidents(p, a.attemptId)).length, 1);
        const second = await strayClean(env, a, 'two');
        await ackApplied(env, w, a, first);
        await resumeRefused(env, w);
        assert.equal(await actionCount(p, second), 0);
        await ackApplied(env, w, a, second);
        await resumeApplied(env, w);
      }),
  );

  await t.test(
    'independent hold, variant B: an unresolved incident on another released attempt blocks only resume',
    () =>
      withProfile(async (env) => {
        const { p } = env;
        const w = await fresh(env);
        const a = await released(env, w, 'vb-a');
        const b = await released(env, w, 'vb-b');
        const ia = await strayClean(env, a, 'a');
        const ib = await strayClean(env, b, 'b');
        await ackApplied(env, w, a, ia);
        await resumeRefused(env, w);
        assert.equal(await actionCount(p, ib), 0);
        await ackApplied(env, w, b, ib);
        await resumeApplied(env, w);
      }),
  );

  await t.test(
    'cross-attempt reported_conflict or amount-bearing incident does not block a clean ack',
    () =>
      withProfile(async (env) => {
        const w = await fresh(env);
        const clean = await released(env, w, 'x-clean');
        const rc = await released(env, w, 'x-rc');
        const am = await released(env, w, 'x-am');
        const ic = await strayClean(env, clean, 'c');
        const irc = await conflictOn(env, rc, 'r');
        const iam = await inject(
          env,
          am,
          { kind: 'partial', amount: '0.000001', tag: 'amt' },
          'state_mismatch',
        );
        await ackApplied(env, w, clean, ic);
        await resumeRefused(env, w);
        await ackRefused(env, w, rc, irc);
        await ackRefused(env, w, am, iam);
        await resumeRefused(env, w);
      }),
  );

  await t.test(
    'a stray arriving after the ack is a new unacknowledged hold',
    () =>
      withProfile(async (env) => {
        const w = await fresh(env);
        const a = await released(env, w, 'late');
        const first = await strayClean(env, a, 'one');
        await ackApplied(env, w, a, first);
        const late = await strayClean(env, a, 'late');
        assert.notEqual(late, first);
        await resumeRefused(env, w);
        await ackApplied(env, w, a, late);
        await resumeApplied(env, w);
      }),
  );

  await t.test('no dispatch happened anywhere in the suite', () => {
    assert.equal(totalDispatches, 0);
  });
});
