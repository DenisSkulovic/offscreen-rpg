import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createEntitlementServices,
  type SetFeatureInput,
} from '../../src/index.js';
import {
  createTestDatabase,
  must,
  type TestDatabase,
} from '../fixtures/database.js';

const { features } = createEntitlementServices();

let t: TestDatabase;
before(async () => {
  t = await createTestDatabase();
});
after(async () => {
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

test('ENT-1 the catalog holds live_writing, and any other name, retired daily_steps included, is invalid_input', async () => {
  const userId = user();
  const features = featuresOf(await read(userId));
  assert.deepEqual(
    features.map((f) => [f.feature, f.kind, f.held]),
    [['live_writing', 'boolean', false]],
  );
  const invalid = { status: 'denied', reason: 'invalid_input' };
  for (const name of ['image_generation', 'daily_steps']) {
    assert.deepEqual(await check(userId, name), invalid);
    assert.deepEqual(await set(change({ userId, feature: name })), invalid);
  }
  assert.deepEqual(await changeRows(userId), []);
});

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

test('ENT-7 repeating a change identity returns existing, or conflict for different input', async () => {
  const userId = user();
  const input = change({ userId });
  await set(input);
  assert.deepEqual(await set(input), { status: 'existing', version: 1 });
  assert.deepEqual(await set({ ...input, held: false }), {
    status: 'conflict',
  });
  assert.deepEqual(await set({ ...input, reason: 'another' }), {
    status: 'conflict',
  });
  assert.equal((await changeRows(userId)).length, 1);
  assert.deepEqual(await check(userId, 'live_writing'), { status: 'held' });
});

test('ENT-7 a repeat arriving while the first call is in progress answers existing or conflict', async () => {
  const userId = user();
  const input = change({ userId });
  const same = await Promise.all([set(input), set(input), set(input)]);
  assert.deepEqual(
    same.map((r) => r.status).sort(),
    ['existing', 'existing', 'updated'],
    JSON.stringify(same),
  );

  const other = user();
  const shared = randomUUID();
  const mixed = await Promise.all([
    set(change({ userId: user(), changeId: shared })),
    set(change({ userId: other, changeId: shared })),
  ]);
  assert.deepEqual(
    mixed.map((r) => r.status).sort(),
    ['conflict', 'updated'],
    JSON.stringify(mixed),
  );
  const { rows } = await t.admin.query(
    'select user_id from entitlement_change where id = $1',
    [shared],
  );
  assert.equal(rows.length, 1);
  const { rows: states } = await t.admin.query<{ n: number }>(
    'select count(*)::int as n from entitlement_feature f where not exists (select 1 from entitlement_change c where c.user_id = f.user_id and c.feature = f.feature and c.version = f.version)',
  );
  assert.equal(
    must(states[0]).n,
    0,
    'every feature state has its change record',
  );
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
  const [live] = featuresOf(await read(userId));
  const view = must(live, 'the live_writing view');
  assert.equal(view.source, 'operator');
  assert.equal(view.held, true);
  assert.equal(view.version, 1);
  assert.equal(view.lastChange?.operator, 'operator-1');
  assert.equal(view.lastChange.reason, 'early access');
  assert.match(view.lastChange.at, /^\d{4}-\d\d-\d\dT.*Z$/);
});

test('ENT-16 of concurrent changes naming the same version exactly one is recorded', async () => {
  for (const expectedVersion of [null, 1]) {
    const userId = user();
    if (expectedVersion === 1) {
      await set(change({ userId }));
    }
    const results = await Promise.all(
      [true, false, true].map((held) =>
        set(change({ userId, held, expectedVersion })),
      ),
    );
    assert.equal(
      results.filter((r) => r.status === 'updated').length,
      1,
      JSON.stringify(results),
    );
    assert.equal(
      results.filter(
        (r) => r.status === 'denied' && r.reason === 'version_mismatch',
      ).length,
      2,
    );
    assert.equal((await changeRows(userId)).length, (expectedVersion ?? 0) + 1);
  }
});

test('ENT-17 inputs outside the bounds are invalid_input and write nothing', async () => {
  const userId = user();
  const invalid = { status: 'denied', reason: 'invalid_input' };
  const cases: SetFeatureInput[] = [
    change({ userId: '' }),
    change({ userId: 'u'.repeat(257) }),
    change({ userId, operator: '' }),
    change({ userId, reason: '' }),
    change({ userId, reason: 'r'.repeat(1001) }),
    change({ userId, changeId: 'not-a-uuid' }),
    change({ userId, expectedVersion: 0 }),
  ];
  for (const input of cases) {
    assert.deepEqual(
      await set(input),
      invalid,
      JSON.stringify(input).slice(0, 80),
    );
  }
  assert.deepEqual(await set(change({ userId, reason: 'r'.repeat(1000) })), {
    status: 'updated',
    version: 1,
  });
  assert.equal((await changeRows(userId)).length, 1);
  assert.deepEqual(await check('', 'live_writing'), invalid);
  assert.deepEqual(await read(''), invalid);
});
