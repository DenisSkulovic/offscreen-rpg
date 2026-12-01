// D6-SQLREF: offline proof of the shared refusal recognition, with the actual installed workspace classes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import { DatabaseTransactionError } from '@offscreen/db';
import { CustodyRefusal } from '@offscreen/story-execution/server';
import { FixtureRollback } from './story-execution-fixture/faults.mjs';
import { SQL_HARNESS_FILES } from './story-execution-fixture/artifact-identity.mjs';
import {
  classifyError,
  commitUnknown,
  isRefusal,
  outcomeOf,
  refusalOf,
  rollbackOf,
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
    /rollbackOf\(\s*act\(ctx, a, 'publish', null, refsA\.result\),\s*FixtureRollback/,
  );
  assert.match(pub, /commitUnknown\(act\(ctx, b, 'publish'/);
  assert.match(pub, /const reason = await refusalOf\(\(\) =>\s*admitOps/);
  assert.ok(
    SQL_HARNESS_FILES.includes('story-execution-fixture/refusal-proof.mjs'),
  );
});
