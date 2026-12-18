import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

// Unit checks of the read paths on a fake executor; the database-backed behavior is in
// test/integration/entitlements.integration.ts (NOT RUN without Docker).
const require = createRequire(import.meta.url);
const {
  checkFeature,
  checkQuota,
  readFeatures,
} = require('@offscreen/entitlements');

/** An executor whose select chain resolves to `rows`, or rejects with `failure`. */
function fakeDb({ rows = [], failure } = {}) {
  const reads = [];
  const chain = {
    from: () => chain,
    innerJoin: () => chain,
    where: () => {
      reads.push('where');
      return failure === undefined
        ? Promise.resolve(rows)
        : Promise.reject(failure);
    },
  };
  return { db: { select: () => chain }, reads };
}

const unreadable = new Error('state unreadable');
const lookup = { userId: 'user-1' };

test('ENT-14 a feature check whose state cannot be read rejects instead of answering from the default', async () => {
  const { db } = fakeDb({ failure: unreadable });
  await assert.rejects(
    checkFeature(db, { ...lookup, feature: 'daily_steps' }),
    unreadable,
  );
});

test('ENT-14 a quota check whose state cannot be read rejects', async () => {
  const { db } = fakeDb({ failure: unreadable });
  await assert.rejects(
    checkQuota(db, { ...lookup, feature: 'daily_steps' }),
    unreadable,
  );
});

test('ENT-14 a features read that cannot read the state rejects', async () => {
  const { db } = fakeDb({ failure: unreadable });
  await assert.rejects(readFeatures(db, lookup), unreadable);
});

test('ENT-2 a feature never changed is answered from the catalog default', async () => {
  const { db } = fakeDb();
  assert.deepEqual(
    await checkFeature(db, { ...lookup, feature: 'daily_steps' }),
    { status: 'held' },
  );
  assert.deepEqual(
    await checkFeature(db, { ...lookup, feature: 'live_writing' }),
    { status: 'denied', reason: 'feature_not_held' },
  );
});

test('ENT-2 a revoking last change denies a feature held by default', async () => {
  const { db } = fakeDb({ rows: [{ held: false, dailyLimit: null }] });
  assert.deepEqual(
    await checkFeature(db, { ...lookup, feature: 'daily_steps' }),
    { status: 'denied', reason: 'feature_not_held' },
  );
});

test('ENT-3 a quota check on a metered feature the account does not hold is feature_not_held without counting', async () => {
  const { db, reads } = fakeDb({ rows: [{ held: false, dailyLimit: null }] });
  assert.deepEqual(
    await checkQuota(db, { ...lookup, feature: 'daily_steps' }),
    { status: 'denied', reason: 'feature_not_held' },
  );
  assert.equal(reads.length, 1);
});

test('ENT-3 a quota check on a boolean feature is invalid_input', async () => {
  const { db, reads } = fakeDb();
  assert.deepEqual(
    await checkQuota(db, { ...lookup, feature: 'live_writing' }),
    { status: 'denied', reason: 'invalid_input' },
  );
  assert.equal(reads.length, 0);
});

test('ENT-1 ENT-17 a feature outside the catalog or a user outside the bounds is invalid_input before any read', async () => {
  const { db, reads } = fakeDb();
  const invalid = { status: 'denied', reason: 'invalid_input' };
  assert.deepEqual(
    await checkFeature(db, { ...lookup, feature: 'unknown' }),
    invalid,
  );
  assert.deepEqual(
    await checkFeature(db, { userId: '', feature: 'daily_steps' }),
    invalid,
  );
  assert.deepEqual(
    await checkFeature(db, { userId: 'x'.repeat(257), feature: 'daily_steps' }),
    invalid,
  );
  assert.deepEqual(await readFeatures(db, { userId: '' }), invalid);
  assert.equal(reads.length, 0);
});

test('ENT-10 an account never changed shows every feature from the default with no version or last change', async () => {
  const { db } = fakeDb();
  const read = await readFeatures(db, lookup);
  assert.equal(read.status, 'features');
  assert.equal(read.features.length, 2);
  for (const view of read.features) {
    assert.equal(view.source, 'default');
    assert.equal(view.version, null);
    assert.equal(view.lastChange, null);
  }
  const steps = read.features.find((view) => view.feature === 'daily_steps');
  assert.equal(steps.held, true);
  assert.equal(typeof steps.limit, 'number');
  const writing = read.features.find((view) => view.feature === 'live_writing');
  assert.equal(writing.held, false);
  assert.equal(writing.limit, null);
});
