import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import {
  createEntitlementServices,
  type SetFeatureInput,
} from '../../src/index.js';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';

const { features } = createEntitlementServices();

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});

const user = () => `user-${randomUUID()}`;

const change = (
  input: Partial<SetFeatureInput> & { userId: string },
): SetFeatureInput => ({
  changeId: randomUUID(),
  feature: 'live_writing',
  held: true,
  expectedVersion: null,
  operator: 'operator-1',
  reason: 'closed access',
  ...input,
});

const set = (input: SetFeatureInput) =>
  t.db.transaction((tx) => features.setFeature(tx, input));
const check = (userId: string, feature: string) =>
  t.db.transaction((tx) => features.checkFeature(tx, { userId, feature }));
const read = (userId: string) =>
  t.db.transaction((tx) => features.readFeatures(tx, { userId }));

interface ChangeRow {
  id: string;
  feature: string;
  version: number;
  previous_held: boolean | null;
  held: boolean;
  operator_id: string;
  reason: string;
  changed_at: unknown;
}

/** The features of a read that must have succeeded. */
function featuresOf(result: Awaited<ReturnType<typeof read>>) {
  assert.equal(result.status, 'features');
  return result.features;
}

const changeRows = async (userId: string) =>
  (
    await t.admin.query<ChangeRow>(
      'select * from entitlement_change where user_id = $1 order by version',
      [userId],
    )
  ).rows;

test('ENT-2 checkFeature answers from the last change, or from the default when there is none', async () => {
  const userId = user();
  const notHeld = { status: 'denied', reason: 'feature_not_held' };
  assert.deepEqual(await check(userId, 'live_writing'), notHeld);

  assert.equal((await set(change({ userId }))).status, 'updated');
  assert.deepEqual(await check(userId, 'live_writing'), { status: 'held' });
  assert.equal(
    (await set(change({ userId, held: false, expectedVersion: 1 }))).status,
    'updated',
  );
  assert.deepEqual(await check(userId, 'live_writing'), notHeld);
  assert.equal((await changeRows(userId)).length, 2);
});

test('ENT-6 ENT-12 setFeature versions each change and records it; a stale version changes nothing', async () => {
  const userId = user();
  const first = change({ userId });
  assert.deepEqual(await set(first), { status: 'updated', version: 1 });
  for (const expectedVersion of [null, 7]) {
    assert.deepEqual(
      await set(change({ userId, held: false, expectedVersion })),
      { status: 'denied', reason: 'version_mismatch' },
    );
  }
  assert.deepEqual(
    await set(change({ userId, held: false, expectedVersion: 1 })),
    { status: 'updated', version: 2 },
  );

  const rows = await changeRows(userId);
  assert.deepEqual(
    rows.map((r) => [
      r.id === first.changeId,
      r.feature,
      r.version,
      r.previous_held,
      r.held,
      r.operator_id,
      r.reason,
    ]),
    [
      [true, 'live_writing', 1, false, true, 'operator-1', 'closed access'],
      [false, 'live_writing', 2, true, false, 'operator-1', 'closed access'],
    ],
  );
  assert.ok(rows.every((r) => r.changed_at instanceof Date));
});

/** Makes one change, and a second one that waits for the first to commit. */
async function overlap(first: SetFeatureInput, second: SetFeatureInput) {
  const { made, waiting } = await t.db.transaction(async (tx) => {
    const made = await features.setFeature(tx, first);
    const waiting = set(second);
    await t.waitUntilBlocked();
    return { made, waiting };
  });
  return [made, await waiting];
}

test('ENT-7 a repeat that arrives while the first call is in progress answers existing', async () => {
  const input = change({ userId: user() });
  assert.deepEqual(await overlap(input, input), [
    { status: 'updated', version: 1 },
    { status: 'existing', version: 1 },
  ]);
});

test('ENT-7 a change identity another account’s change is using answers conflict and changes nothing', async () => {
  const first = change({ userId: user() });
  const second = change({ userId: user(), changeId: first.changeId });
  assert.deepEqual(await overlap(first, second), [
    { status: 'updated', version: 1 },
    { status: 'conflict' },
  ]);
  const { rows } = await t.admin.query(
    'select 1 from entitlement_feature where user_id = $1',
    [second.userId],
  );
  assert.deepEqual(rows, []);
});

test('ENT-9 a change touches only its own account', async () => {
  const userId = user();
  const other = user();
  await set(change({ userId: other }));
  await set(change({ userId }));
  await set(change({ userId, held: false, expectedVersion: 1 }));
  assert.deepEqual(await check(other, 'live_writing'), { status: 'held' });
  assert.deepEqual(await check(userId, 'live_writing'), {
    status: 'denied',
    reason: 'feature_not_held',
  });
});

test('ENT-10 readFeatures shows each feature with its source, version and last change', async () => {
  const userId = user();
  assert.deepEqual(featuresOf(await read(userId)), [
    {
      feature: 'live_writing',
      kind: 'boolean',
      held: false,
      source: 'default',
      version: null,
      lastChange: null,
    },
  ]);
  await set(change({ userId, reason: 'early access' }));
  await set(
    change({
      userId,
      held: false,
      expectedVersion: 1,
      operator: 'operator-2',
      reason: 'access ended',
    }),
  );
  const [view] = featuresOf(await read(userId));
  assert.ok(view?.lastChange, 'the live_writing view');
  const { at, ...lastChange } = view.lastChange;
  assert.deepEqual(
    { ...view, lastChange },
    {
      feature: 'live_writing',
      kind: 'boolean',
      held: false,
      source: 'operator',
      version: 2,
      lastChange: { operator: 'operator-2', reason: 'access ended' },
    },
  );
  assert.match(at, /^\d{4}-\d\d-\d\dT.*Z$/);
});

test('ENT-16 of two changes at once that name the same version only the first is recorded', async () => {
  for (const expectedVersion of [null, 1]) {
    const userId = user();
    if (expectedVersion === 1) {
      await set(change({ userId }));
    }
    const version = (expectedVersion ?? 0) + 1;
    assert.deepEqual(
      await overlap(
        change({ userId, held: false, expectedVersion }),
        change({ userId, held: true, expectedVersion }),
      ),
      [
        { status: 'updated', version },
        { status: 'denied', reason: 'version_mismatch' },
      ],
    );
    assert.equal((await changeRows(userId)).length, version);
    assert.equal((await check(userId, 'live_writing')).status, 'denied');
  }
});
