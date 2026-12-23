import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

// Unit checks of the read paths on a fake executor; the database-backed behavior is in
// test/integration/entitlements.integration.ts (NOT RUN without Docker).
const require = createRequire(import.meta.url);
const { createEntitlementServices } = require('@offscreen/entitlements');
const { reads: features } = createEntitlementServices();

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
    features.checkFeature(db, { ...lookup, feature: 'live_writing' }),
    unreadable,
  );
});

test('ENT-14 a features read that cannot read the state rejects', async () => {
  const { db } = fakeDb({ failure: unreadable });
  await assert.rejects(features.readFeatures(db, lookup), unreadable);
});

test('ENT-2 a feature never changed is answered from the catalog default', async () => {
  const { db } = fakeDb();
  assert.deepEqual(
    await features.checkFeature(db, { ...lookup, feature: 'live_writing' }),
    { status: 'denied', reason: 'feature_not_held' },
  );
});

test('ENT-2 a granting last change holds the feature', async () => {
  const { db } = fakeDb({ rows: [{ held: true }] });
  assert.deepEqual(
    await features.checkFeature(db, { ...lookup, feature: 'live_writing' }),
    { status: 'held' },
  );
});

test('ENT-1 daily_steps is retired: naming it is invalid_input before any read', async () => {
  const { db, reads } = fakeDb();
  assert.deepEqual(
    await features.checkFeature(db, { ...lookup, feature: 'daily_steps' }),
    { status: 'denied', reason: 'invalid_input' },
  );
  assert.equal(reads.length, 0);
});

test('ENT-1 ENT-17 a feature outside the catalog or a user outside the bounds is invalid_input before any read', async () => {
  const { db, reads } = fakeDb();
  const invalid = { status: 'denied', reason: 'invalid_input' };
  assert.deepEqual(
    await features.checkFeature(db, { ...lookup, feature: 'unknown' }),
    invalid,
  );
  assert.deepEqual(
    await features.checkFeature(db, { userId: '', feature: 'live_writing' }),
    invalid,
  );
  assert.deepEqual(
    await features.checkFeature(db, {
      userId: 'x'.repeat(257),
      feature: 'live_writing',
    }),
    invalid,
  );
  assert.deepEqual(await features.readFeatures(db, { userId: '' }), invalid);
  assert.equal(reads.length, 0);
});

test('ENT-10 an account never changed shows the catalog from the default with no version or last change', async () => {
  const { db } = fakeDb();
  assert.deepEqual(await features.readFeatures(db, lookup), {
    status: 'features',
    features: [
      {
        feature: 'live_writing',
        kind: 'boolean',
        held: false,
        source: 'default',
        version: null,
        lastChange: null,
      },
    ],
  });
});
