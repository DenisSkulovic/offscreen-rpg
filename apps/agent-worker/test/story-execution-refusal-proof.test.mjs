// D6-SQLREF: offline proof of the shared refusal recognition, with the actual installed workspace classes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import { DatabaseTransactionError } from '@offscreen/db';
import { CustodyRefusal } from '@offscreen/story-execution/server';
import { AdmissionRefusal } from './story-execution-fixture/admission.mjs';
import { FixtureRollback } from './story-execution-fixture/faults.mjs';
import { laneInternals } from './story-execution-fixture/sql-publication.mjs';
import { SQL_HARNESS_FILES } from './story-execution-fixture/artifact-identity.mjs';
import {
  admissionRefusalOf,
  classifyAdmissionError,
  classifyError,
  commitUnknown,
  isRefusal,
  outcomeOf,
  refusalOf,
  rollbackOf,
  rollbackOutcome,
} from './story-execution-fixture/refusal-proof.mjs';

const root = new URL('../../../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const fixture = (n) =>
  read(`apps/agent-worker/test/story-execution-fixture/${n}`);

/** The previous direct-only recognition, kept to demonstrate what it missed. */
async function legacyRefusalOf(subject) {
  try {
    await (typeof subject === 'function' ? subject() : subject);
  } catch (error) {
    if (error instanceof CustodyRefusal) return error.reason;
    return `non-refusal:${error?.name ?? 'unknown'}`;
  }
  return 'resolved';
}

const wrap = (category, cause) =>
  new DatabaseTransactionError(category, 'managed', cause);
const asyncThrow = (e) => async () => {
  throw e;
};
const syncThrow = (e) => () => {
  throw e;
};

test('genuine direct refusals are recognized for sync throws, async throws, promises and functions', async () => {
  const r = new CustodyRefusal('provenance');
  assert.equal(await refusalOf(asyncThrow(r)), 'provenance');
  assert.equal(await refusalOf(syncThrow(r)), 'provenance');
  assert.equal(await refusalOf(Promise.reject(r)), 'provenance');
  assert.equal(await refusalOf(() => Promise.reject(r)), 'provenance');
  assert.deepEqual(
    { ...classifyError(r) },
    { kind: 'refusal', reason: 'provenance', wrapped: false },
  );
});

test('a genuine application DatabaseTransactionError with a DIRECT CustodyRefusal cause is recognized; the direct-only helper missed it', async () => {
  const refusal = new CustodyRefusal('invalid-input');
  // the managed-transaction wrapping of a callback error: category application, original error as DIRECT cause
  const wrapped = wrap('application', refusal);
  assert.ok(wrapped instanceof DatabaseTransactionError);
  assert.equal(wrapped.category, 'application');
  assert.equal(wrapped.cause, refusal);
  assert.equal(await refusalOf(asyncThrow(wrapped)), 'invalid-input');
  assert.equal(await refusalOf(syncThrow(wrapped)), 'invalid-input');
  assert.equal(classifyError(wrapped).wrapped, true);
  assert.equal(
    await legacyRefusalOf(asyncThrow(wrapped)),
    'non-refusal:DatabaseTransactionError',
  );
  assert.equal(isRefusal(await legacyRefusalOf(asyncThrow(wrapped))), false);
});

test('resolved results are distinguished from refusals and failures', async () => {
  assert.equal(await refusalOf(async () => 'ok'), 'resolved');
  assert.equal(await refusalOf(Promise.resolve(1)), 'resolved');
  assert.equal(await refusalOf(() => 2), 'resolved');
  assert.deepEqual(
    { ...(await outcomeOf(async () => {})) },
    { kind: 'resolved' },
  );
  assert.equal(isRefusal('resolved'), false);
});

test('generic failures are unexpected and never refusals', async () => {
  for (const value of [
    new Error('boom'),
    new TypeError('x'),
    new RangeError('y'),
    'provenance',
    null,
    undefined,
    42,
    { reason: 'provenance' },
  ]) {
    const reason = await refusalOf(asyncThrow(value));
    assert.equal(reason, 'non-refusal:unexpected');
    assert.equal(isRefusal(reason), false);
  }
  assert.equal(
    await commitUnknown(asyncThrow(new Error('commit-unknown'))),
    false,
  );
});

test('forged refusal-shaped errors, nested causes and wrong categories are not refusals', async () => {
  const real = new CustodyRefusal('provenance');
  const forged = [
    Object.assign(new Error('provenance'), { reason: 'provenance' }),
    Object.assign(new Error('CustodyRefusal'), {
      name: 'CustodyRefusal',
      reason: 'provenance',
    }),
    { name: 'CustodyRefusal', reason: 'provenance', message: 'provenance' },
    Object.assign(Object.create(CustodyRefusal.prototype), {
      reason: 'provenance',
    }), // prototype-shaped, never constructed
    new Error('wrapper', { cause: real }), // cause on a non-transaction error
    wrap(
      'application',
      Object.assign(new Error('provenance'), { reason: 'provenance' }),
    ),
    wrap('application', new Error('outer', { cause: real })), // nested, not direct
    wrap('application', wrap('application', real)), // nested transaction error
    wrap('application', undefined),
  ];
  for (const e of forged.slice(0, 3))
    assert.equal(classifyError(e).kind, 'unexpected');
  // the prototype-shaped object does pass instanceof; it is the one documented limit of instanceof recognition
  assert.equal(forged[3] instanceof CustodyRefusal, true);
  for (const e of forged.slice(4))
    assert.equal(classifyError(e).kind, 'unexpected', String(e));
  for (const category of [
    'constraint',
    'timeout',
    'unavailable',
    'serialization',
    'deadlock',
    'lock-timeout',
    'saturated',
    'cancelled',
    'invalid-config',
  ])
    assert.equal(
      classifyError(wrap(category, real)).kind,
      'unexpected',
      category,
    );
});

test('commit-unknown is recognized only as the genuine transaction error and is never unwrapped into a refusal', async () => {
  const real = new CustodyRefusal('provenance');
  const unknown = wrap('commit-unknown', new Error('connection lost'));
  assert.equal(await commitUnknown(asyncThrow(unknown)), true);
  assert.equal(await commitUnknown(syncThrow(unknown)), true);
  assert.equal(
    await refusalOf(asyncThrow(unknown)),
    'non-refusal:commit-unknown',
  );
  // a commit-unknown carrying a refusal cause stays commit-unknown, not a refusal
  const confusing = wrap('commit-unknown', real);
  assert.equal(
    await refusalOf(asyncThrow(confusing)),
    'non-refusal:commit-unknown',
  );
  assert.equal(await commitUnknown(asyncThrow(confusing)), true);
  // duck-typed look-alikes and other categories do not count
  assert.equal(
    await commitUnknown(
      asyncThrow(Object.assign(new Error('x'), { category: 'commit-unknown' })),
    ),
    false,
  );
  assert.equal(
    await commitUnknown(asyncThrow(wrap('application', real))),
    false,
  );
  assert.equal(
    await commitUnknown(asyncThrow(wrap('unavailable', new Error('x')))),
    false,
  );
  assert.equal(await commitUnknown(async () => 'ok'), false);
  assert.equal(await commitUnknown(asyncThrow(real)), false);
});

test('the deliberate publication rollback is the actual FixtureRollback, direct or as the direct application cause', async () => {
  const rb = new FixtureRollback();
  assert.equal(await rollbackOf(asyncThrow(rb), FixtureRollback), true);
  assert.equal(await rollbackOf(syncThrow(rb), FixtureRollback), true);
  assert.equal(
    await rollbackOf(asyncThrow(wrap('application', rb)), FixtureRollback),
    true,
  );
  assert.equal(
    await rollbackOf(asyncThrow(wrap('application', rb)), FixtureRollback),
    true,
  );
  // nothing else
  assert.equal(await rollbackOf(async () => 'ok', FixtureRollback), false);
  assert.equal(
    await rollbackOf(asyncThrow(new Error('rollback')), FixtureRollback),
    false,
  );
  assert.equal(
    await rollbackOf(
      asyncThrow(Object.assign(new Error('x'), { name: 'FixtureRollback' })),
      FixtureRollback,
    ),
    false,
  );
  assert.equal(
    await rollbackOf(asyncThrow(wrap('timeout', rb)), FixtureRollback),
    false,
  );
  assert.equal(
    await rollbackOf(asyncThrow(wrap('commit-unknown', rb)), FixtureRollback),
    false,
  );
  assert.equal(
    await rollbackOf(
      asyncThrow(wrap('application', new Error('o', { cause: rb }))),
      FixtureRollback,
    ),
    false,
  );
  assert.equal(
    await rollbackOf(
      asyncThrow(new CustodyRefusal('provenance')),
      FixtureRollback,
    ),
    false,
  );
  class Other extends Error {}
  assert.equal(
    await rollbackOf(asyncThrow(new Other()), FixtureRollback),
    false,
  );
  assert.equal(await rollbackOf(asyncThrow(rb), undefined), false);
});

test('exact owning-source reasons are pinned: parked gate is provenance, eligible reserved gate is pending-binding', () => {
  const lock = read('packages/domain/story-execution/src/server/lock.ts');
  const unbound = lock.slice(lock.indexOf('// Unbound: only a matching gate'));
  const provenanceAt = unbound.indexOf(
    "throw new CustodyRefusal('provenance')",
  );
  const guard = unbound.indexOf("row.phase !== 'dispatching'");
  const unreservedAt = unbound.indexOf(
    "throw new CustodyRefusal('unreserved-native')",
  );
  const pendingAt = unbound.indexOf(
    "throw new CustodyRefusal('pending-binding')",
  );
  assert.ok(
    guard > 0 &&
      guard < provenanceAt &&
      provenanceAt < unreservedAt &&
      unreservedAt < pendingAt,
  );
  const dispatch = fixture('sql-dispatch.mjs');
  const zero = dispatch.slice(
    dispatch.indexOf('async function zeroPositiveRace'),
    dispatch.indexOf('async function bindAndGate'),
  );
  assert.match(zero, /gateUnbound === 'provenance'/);
  assert.doesNotMatch(
    zero,
    /gateUnbound === '(pending-binding|unreserved-native)'/,
  );
  assert.match(
    zero,
    /sameRow\(ctx, beforeGate, await exec\(ctx, a\), 'parked gate'\)/,
  );
  assert.match(zero, /effectsBeforeGate/);
  const bind = dispatch.slice(dispatch.indexOf('async function bindAndGate'));
  assert.match(bind, /pending === 'pending-binding'/);
  // notice validation in the owning source refuses invalid-input; the scenario requires exactly that
  const owner = read('packages/domain/story-execution/src/server/dispatch.ts');
  const valid = owner.slice(
    owner.indexOf('function validNotice'),
    owner.indexOf('/** Private Negative registry'),
  );
  assert.match(valid, /throw new CustodyRefusal\('invalid-input'\)/);
  assert.match(dispatch, /crossed === 'invalid-input'/);
  assert.match(dispatch, /refusal === 'provenance'/);
  assert.equal((dispatch.match(/\)\) ===\s*'invalid-input'/g) ?? []).length, 2);
});

test('the scenario modules use only the shared recognition', () => {
  for (const name of [
    'sql-dispatch.mjs',
    'sql-custody.mjs',
    'sql-publication.mjs',
  ]) {
    const src = fixture(name);
    assert.doesNotMatch(src, /nonRefusalRejection/, name);
    assert.doesNotMatch(src, /instanceof CustodyRefusal/, name);
    assert.doesNotMatch(src, /error\?\.reason/, name);
    assert.doesNotMatch(src, /non-refusal error/, name);
  }
  assert.match(fixture('sql-dispatch.mjs'), /from '\.\/refusal-proof\.mjs'/);
  assert.match(fixture('sql-custody.mjs'), /from '\.\/refusal-proof\.mjs'/);
  const pub = fixture('sql-publication.mjs');
  assert.match(
    pub,
    /rollbackOutcome\(\s*act\(ctx, a, 'publish', null, refsA\.result\),\s*FixtureRollback/,
  );
  assert.match(pub, /\[observed: \$\{rolled\.outcome\}\]/);
  assert.match(pub, /commitUnknown\(act\(ctx, b, 'publish'/);
  assert.match(
    pub,
    /admissionRefusalOf\(\(\) =>\s*ctx\.admit\(captureFor\(attempt, \{ seq: 1, base: a\.sceneId \}\)\)/,
  );
  assert.doesNotMatch(pub, /admitOps\(ctx, 1, \{\s*\.\.\.crossedIds/);
  assert.ok(
    SQL_HARNESS_FILES.includes('story-execution-fixture/refusal-proof.mjs'),
  );
});

test('admission refusals: genuine direct and wrapped AdmissionRefusal only; custody and admission stay distinct', async () => {
  const stale = new AdmissionRefusal('stale');
  assert.deepEqual(
    { ...classifyAdmissionError(stale) },
    { kind: 'admission-refusal', reason: 'stale', wrapped: false },
  );
  assert.equal(await admissionRefusalOf(asyncThrow(stale)), 'stale');
  assert.equal(await admissionRefusalOf(syncThrow(stale)), 'stale');
  assert.equal(await admissionRefusalOf(Promise.reject(stale)), 'stale');
  const wrapped = wrap('application', stale);
  assert.deepEqual(
    { ...classifyAdmissionError(wrapped) },
    { kind: 'admission-refusal', reason: 'stale', wrapped: true },
  );
  assert.equal(await admissionRefusalOf(asyncThrow(wrapped)), 'stale');
  assert.equal(await admissionRefusalOf(async () => 'ok'), 'resolved');
  // the custody helpers never accept an admission refusal, directly or wrapped
  assert.equal(classifyError(stale).kind, 'unexpected');
  assert.equal(classifyError(wrapped).kind, 'unexpected');
  assert.equal(await refusalOf(asyncThrow(wrapped)), 'non-refusal:unexpected');
  // and the admission helper never accepts a custody refusal
  const custody = new CustodyRefusal('stale');
  assert.equal(classifyAdmissionError(custody).kind, 'unexpected');
  assert.equal(
    classifyAdmissionError(wrap('application', custody)).kind,
    'unexpected',
  );
  assert.equal(
    await admissionRefusalOf(asyncThrow(custody)),
    'non-refusal:unexpected',
  );
  assert.equal(isRefusal(await admissionRefusalOf(asyncThrow(custody))), false);
  // wrong categories, nesting and forged look-alikes
  for (const category of [
    'constraint',
    'timeout',
    'unavailable',
    'commit-unknown',
    'serialization',
  ])
    assert.equal(
      classifyAdmissionError(wrap(category, stale)).kind,
      'unexpected',
      category,
    );
  assert.equal(
    classifyAdmissionError(
      wrap('application', new Error('o', { cause: stale })),
    ).kind,
    'unexpected',
  );
  assert.equal(
    classifyAdmissionError(wrap('application', wrap('application', stale)))
      .kind,
    'unexpected',
  );
  assert.equal(
    classifyAdmissionError(new Error('x', { cause: stale })).kind,
    'unexpected',
  );
  for (const forged of [
    Object.assign(new Error('stale'), { reason: 'stale' }),
    Object.assign(new Error('stale'), {
      name: 'AdmissionRefusal',
      reason: 'stale',
    }),
    { name: 'AdmissionRefusal', reason: 'stale' },
    wrap(
      'application',
      Object.assign(new Error('stale'), {
        name: 'AdmissionRefusal',
        reason: 'stale',
      }),
    ),
  ])
    assert.equal(classifyAdmissionError(forged).kind, 'unexpected');
  assert.equal(
    await admissionRefusalOf(asyncThrow(new Error('boom'))),
    'non-refusal:unexpected',
  );
  // the exact reason matters: a different admission reason is not "stale"
  for (const other of [
    'conflict',
    'consumed',
    'invalid-input',
    'authority',
    'unknown-owner',
  ])
    assert.notEqual(
      await admissionRefusalOf(
        asyncThrow(wrap('application', new AdmissionRefusal(other))),
      ),
      'stale',
    );
});

test('crossedChoice expects exactly stale from the admission source, through a directly allocated attempt', () => {
  const adm = read(
    'apps/agent-worker/test/story-execution-fixture/admission.mjs',
  );
  const decision = adm.slice(
    adm.indexOf("    if (campaign === null) refuse('stale');"),
    adm.indexOf('    if (campaign.active_operation_id !== null)'),
  );
  assert.match(decision, /campaign\.head_sequence !== baseSequence/);
  assert.match(decision, /refuse\('stale'\)/);
  const pub = fixture('sql-publication.mjs');
  const crossed = pub.slice(
    pub.indexOf('async function crossedChoice'),
    pub.indexOf('// ---- H05 recovery lane'),
  );
  assert.match(crossed, /const attempt = freshIds\(crossedIds\)/);
  assert.match(crossed, /reason === 'stale'/);
  assert.doesNotMatch(crossed, /isRefusal|admitOps\(ctx, 1/);
  for (const needle of [
    'frontierBefore',
    'fixture_operation WHERE operation_id = ${attempt.operationId}',
    'fixture_stage WHERE operation_id = ${attempt.operationId}',
    'FROM outbox WHERE id = ${attempt.operationId}',
  ])
    assert.ok(crossed.includes(needle), needle);
});

test('rollbackOutcome keeps the exact rollbackOf acceptance and reports only a safe finite outcome', async () => {
  const rb = new FixtureRollback();
  const cases = [
    [asyncThrow(rb), true, 'rollback'],
    [asyncThrow(wrap('application', rb)), true, 'rollback-wrapped'],
    [async () => 'ok', false, 'resolved'],
    [
      asyncThrow(new CustodyRefusal('custody-conflict')),
      false,
      'refusal:custody-conflict',
    ],
    [
      asyncThrow(wrap('application', new CustodyRefusal('stale'))),
      false,
      'database-error:application',
    ],
    [asyncThrow(wrap('timeout', rb)), false, 'database-error:timeout'],
    [asyncThrow(new Error('secret message')), false, 'unexpected'],
    [
      asyncThrow(Object.assign(new Error('x'), { name: 'FixtureRollback' })),
      false,
      'unexpected',
    ],
  ];
  for (const [subject, ok, outcome] of cases) {
    const r = await rollbackOutcome(subject, FixtureRollback);
    assert.equal(r.ok, ok, outcome);
    assert.equal(r.outcome, outcome);
    assert.equal(r.ok, await rollbackOf(subject, FixtureRollback));
    assert.doesNotMatch(r.outcome, /secret|message/);
  }
  assert.equal((await rollbackOutcome(asyncThrow(rb), null)).ok, false);
});

test('D6-PUBPROJ: lockScope projects result_sha and publication_bytes so an unpublished row reads SQL null, not undefined', () => {
  const src = fixture('authority.mjs');
  const m =
    /SELECT (operation_id, campaign_id[^`]*?) FROM fixture_operation WHERE/.exec(
      src,
    );
  assert.ok(m, 'explicit fixture_operation SELECT in lockScope');
  const cols = m[1].split(',').map((c) => c.trim());
  for (const c of [
    'result_sha',
    'publication_bytes',
    'phase',
    'version',
    'status_evidence_sha',
  ])
    assert.ok(cols.includes(c), c);
  assert.equal(new Set(cols).size, cols.length);
  assert.match(
    src,
    /fixture_operation WHERE operation_id = \$\{operationId\} FOR UPDATE/,
  );
  const owner = fixture('owner-publication.mjs');
  assert.match(
    owner,
    /locked\.op\.result_sha !== null \|\|\s*locked\.op\.publication_bytes !== null/,
  );
});

// D6-H05: the recovery-lane driver and the scenario source.
const OP = '11111111-1111-4111-8111-111111111111';
const FOREIGN = '22222222-2222-4222-8222-222222222222';
const fakeCtx = (actions) => {
  const calls = [];
  return {
    calls,
    checks: [],
    check(label, ok) {
      this.checks.push([label, ok]);
      if (!ok) throw new Error(`scenario check failed: ${label}`);
    },
    inspect: async () => ({
      story_execution: [
        {
          phase: 'result-ready',
          reason: null,
          version: 1,
          pub_count: 0,
          pub_reservation_id: null,
          pub_reserved_at: null,
          pub_next_at: null,
          pub_until: null,
          due_at: '2026-12-02 14:03:25.217+00',
          terminal_seen_at: null,
          observe_count: 1,
          observe_until: '2026-12-02 14:05:25.217+00',
        },
      ],
      fixture_operation: [{ phase: 'running', version: 1 }],
    }),
    custody: {
      recovery: {
        nextDue: async () => {
          calls.push('nextDue');
          return actions.shift() ?? { kind: 'idle' };
        },
        applyBoundObservation: async () => {
          calls.push('apply');
          return 'applied';
        },
      },
    },
  };
};
const observe = (id) => ({
  kind: 'observe',
  snapshot: { scope: { operationId: id }, runId: 'r' },
  budgetMs: 1000,
});
const publish = (id) => ({
  kind: 'publish',
  result: { operationId: id },
  permit: {},
});

test('lane driver skips foreign observations without any outcome and returns the target observation', async () => {
  const ctx = fakeCtx([
    observe(FOREIGN),
    { kind: 'idle' },
    observe(FOREIGN),
    { kind: 'settled' },
    observe(OP),
  ]);
  const lane = laneInternals.newLane();
  const got = await laneInternals.driveTo(
    ctx,
    { operationId: OP },
    'observe',
    lane,
    5000,
  );
  assert.equal(got.snapshot.scope.operationId, OP);
  assert.deepEqual(
    [lane.foreignObserve, lane.idle, lane.settled, lane.targetObserve],
    [2, 1, 1, 1],
  );
  assert.ok(
    !ctx.calls.includes('apply'),
    'no outcome fabricated for any observation',
  );
});

test('lane driver fails closed on a foreign publication permit or an unexpected target action, and times out boundedly', async () => {
  const foreign = fakeCtx([observe(FOREIGN), publish(FOREIGN)]);
  await assert.rejects(
    laneInternals.driveTo(
      foreign,
      { operationId: OP },
      'observe',
      laneInternals.newLane(),
      5000,
    ),
    /foreign publication permit issued/,
  );
  const early = fakeCtx([publish(OP)]);
  await assert.rejects(
    laneInternals.driveTo(
      early,
      { operationId: OP },
      'observe',
      laneInternals.newLane(),
      5000,
    ),
    /unexpected target publication permit \[lane calls=1 /,
  );
  const quiet = fakeCtx([]);
  const lane = laneInternals.newLane();
  assert.equal(
    await laneInternals.driveTo(
      quiet,
      { operationId: OP },
      'publish',
      lane,
      300,
    ),
    null,
  );
  assert.ok(lane.idle >= 1);
  assert.match(
    laneInternals.laneNote(lane, null),
    /^\[lane calls=\d+ idle=\d+ settled=0 /,
  );
});

test('the H05 scenarios use the real scheduler, the real terminal observation path and exact permit lifecycle', () => {
  const pub = fixture('sql-publication.mjs');
  assert.doesNotMatch(pub, /MAX_LANE_RESERVATIONS|reservation ceiling known/);
  assert.doesNotMatch(pub, /async function permitFor/);
  assert.match(
    pub,
    /applyBoundObservation\(\{\s*snapshot: obs\.snapshot,\s*kind: 'terminal'/,
  );
  assert.match(pub, /'native-terminal'/);
  assert.match(pub, /'permit-invalid'/);
  assert.match(pub, /armUnknownCommit\(ctx, x, 'reconcile', 2\)/);
  assert.match(pub, /\['due-lane-exhaustion', exhaustion\]/);
  // the lane note carries finite counts only, and never an error message
  assert.doesNotMatch(pub, /error\.message|\.stack/);
});

test('lane timestamp helper: raw PostgreSQL strings, Date equivalence, offsets, fractions and null', () => {
  const { ms } = laneInternals;
  const base = Date.UTC(2026, 11, 2, 14, 3, 25, 217);
  assert.equal(ms(null), null);
  assert.equal(ms('2026-12-02 14:03:25.217+00'), base);
  assert.equal(ms('2026-12-02 14:03:25.217+00:00'), base);
  assert.equal(ms('2026-12-02T14:03:25.217Z'), base);
  assert.equal(ms(new Date(base)), base);
  assert.equal(ms('2026-12-02 14:03:25.217+00'), ms(new Date(base)));
  assert.equal(ms('2026-12-02 16:03:25.217+02'), base);
  assert.equal(ms('2026-12-02 19:33:25.217+05:30'), base);
  assert.equal(ms('2026-12-02 19:33:25.217+0530'), base);
  assert.equal(ms('2026-12-02 09:03:25.217-05'), base);
  assert.equal(ms('2026-12-02 14:03:25+00'), base - 217);
  assert.equal(ms('2026-12-02 14:03:25.2+00'), base - 17);
  assert.equal(ms('2026-12-02 14:03:25.217654+00'), base);
});

test('lane timestamp helper fails explicitly instead of reading a bad value as SQL null', () => {
  const { ms } = laneInternals;
  for (const bad of [
    undefined,
    new Date(Number.NaN),
    '',
    'not a date',
    '2026-12-02 14:03:25.217', // no zone
    '2026-13-02 14:03:25+00',
    '2026-12-02 25:03:25+00',
    'infinity',
    1764684205217,
    {},
    true,
  ]) {
    assert.throws(() => ms(bad), /^Error: timestamp: /, String(bad));
  }
});

test('laneState reads realistic raw driver rows (string timestamps) and rejects a missing column', async () => {
  const raw = {
    phase: 'result-ready',
    reason: null,
    version: 9,
    pub_count: 1,
    pub_reservation_id: 'r',
    pub_reserved_at: '2026-12-02 14:03:25.217+00',
    pub_next_at: '2026-12-02 14:03:35.217+00',
    pub_until: '2026-12-02 14:04:25.217+00',
    due_at: '2026-12-02 14:03:35.217+00',
    terminal_seen_at: '2026-12-02 14:03:20.100+00',
    observe_count: 1,
    observe_until: null,
  };
  const ctx = (x) => ({
    inspect: async () => ({
      story_execution: [x],
      fixture_operation: [{ phase: 'running', version: 2 }],
    }),
  });
  const st = await laneInternals.laneState(ctx(raw), { operationId: 'o' });
  const t = Date.UTC(2026, 11, 2, 14, 3, 25, 217);
  assert.equal(st.reservedAt, t);
  assert.equal(st.nextAt - st.reservedAt, 10_000);
  assert.equal(st.until - st.reservedAt, 60_000);
  assert.equal(st.dueAt, st.nextAt);
  assert.equal(st.terminalAt, Date.UTC(2026, 11, 2, 14, 3, 20, 100));
  assert.equal(st.observeUntil, null);
  const dated = await laneInternals.laneState(
    ctx({ ...raw, pub_reserved_at: new Date(t) }),
    { operationId: 'o' },
  );
  assert.equal(dated.reservedAt, st.reservedAt);
  const missing = { ...raw };
  delete missing.due_at;
  await assert.rejects(
    laneInternals.laneState(ctx(missing), { operationId: 'o' }),
    /timestamp: unsupported type|timestamp: /,
  );
});

test('H05 assertions compare the clipped deadline min(nextAt, until) and keep exact spacing', () => {
  const src = readFileSync(
    new URL('./story-execution-fixture/sql-publication.mjs', import.meta.url),
    'utf8',
  );
  assert.match(src, /r2\.dueAt === Math\.min\(r2\.nextAt, r2\.until\)/);
  assert.match(src, /r2\.nextAt - r2\.reservedAt === SPACING_2_MS/);
  assert.match(src, /u1\.dueAt === Math\.min\(u1\.nextAt, u1\.until\)/);
});
