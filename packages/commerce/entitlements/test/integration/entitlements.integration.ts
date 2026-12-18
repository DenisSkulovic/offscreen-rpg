import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  DEFAULT_DAILY_STEPS,
  checkFeature,
  checkQuota,
  readFeatures,
  setFeature,
  type SetFeatureInput,
} from '../../src/index.js';
import {
  createTestDatabase,
  must,
  type TestDatabase,
} from '../fixtures/database.js';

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
  limit: null,
  expectedVersion: null,
  operator: 'operator-1',
  reason: 'closed access',
  ...input,
});

const set = (input: SetFeatureInput) =>
  t.db.transaction((tx) => setFeature(tx, input));
const check = (userId: string, feature: string) =>
  t.db.transaction((tx) => checkFeature(tx, { userId, feature }));
const quota = (userId: string, feature = 'daily_steps') =>
  t.db.transaction((tx) => checkQuota(tx, { userId, feature }));
const read = (userId: string) =>
  t.db.transaction((tx) => readFeatures(tx, { userId }));

interface ChangeRow {
  id: string;
  feature: string;
  version: number;
  previous_held: boolean | null;
  previous_limit: number | null;
  held: boolean;
  daily_limit: number | null;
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

/** A Usage account for the user, created directly: Usage's own API is not this suite's. */
async function usageAccount(userId: string): Promise<string> {
  const id = randomUUID();
  await t.admin.query(
    'insert into usage_account (id, user_id, enabled) values ($1, $2, true)',
    [id, userId],
  );
  return id;
}

const TODAY = `(now() at time zone 'Europe/Vilnius')::date`;

/** One Usage operation of the account, opened `daysAgo` Usage days ago. */
async function operation(
  accountId: string,
  options: {
    readonly mode?: 'live' | 'scripted';
    readonly daysAgo?: number;
    readonly outcome?: 'delivered' | 'failed' | null;
  } = {},
): Promise<void> {
  const { mode = 'live', daysAgo = 0, outcome = null } = options;
  await t.admin.query(
    `insert into usage_operation (id, task_key, mode, account_id, cap_microusd, max_attempts,
       deadline, actor_id, purpose, opened_day, closed_at, outcome, settled_microusd,
       reserved_microusd, attempt_count)
     values ($1, $2, $3, $4, 1000, 1, now() + interval '1 day', 'actor', 'step',
       ${TODAY} - $5::int, $6, $7, 0, 0, 0)`,
    [
      randomUUID(),
      `task/${randomUUID()}`,
      mode,
      accountId,
      daysAgo,
      outcome === null ? null : new Date(),
      outcome,
    ],
  );
}

test('ENT-1 the catalog holds live_writing and daily_steps, and any other name is invalid_input', async () => {
  const userId = user();
  const features = featuresOf(await read(userId));
  assert.deepEqual(
    features.map((f) => [f.feature, f.kind, f.held, f.limit]),
    [
      ['live_writing', 'boolean', false, null],
      ['daily_steps', 'daily', true, DEFAULT_DAILY_STEPS],
    ],
  );
  const invalid = { status: 'denied', reason: 'invalid_input' };
  assert.deepEqual(await check(userId, 'image_generation'), invalid);
  assert.deepEqual(await quota(userId, 'image_generation'), invalid);
  assert.deepEqual(
    await set(change({ userId, feature: 'image_generation' })),
    invalid,
  );
  assert.deepEqual(await changeRows(userId), []);
});

test('ENT-2 checkFeature answers from the last change, or from the default when there is none', async () => {
  const userId = user();
  const notHeld = { status: 'denied', reason: 'feature_not_held' };
  assert.deepEqual(await check(userId, 'live_writing'), notHeld);
  assert.deepEqual(await check(userId, 'daily_steps'), { status: 'held' });

  assert.equal((await set(change({ userId }))).status, 'updated');
  assert.deepEqual(await check(userId, 'live_writing'), { status: 'held' });
  assert.equal(
    (await set(change({ userId, held: false, expectedVersion: 1 }))).status,
    'updated',
  );
  assert.deepEqual(await check(userId, 'live_writing'), notHeld);

  assert.equal(
    (await set(change({ userId, feature: 'daily_steps', held: false }))).status,
    'updated',
  );
  assert.deepEqual(await check(userId, 'daily_steps'), notHeld);
  assert.equal((await changeRows(userId)).length, 3);
});

test('ENT-3 checkQuota answers within, quota_exhausted with the end of the day, or feature_not_held', async () => {
  const userId = user();
  const accountId = await usageAccount(userId);
  await set(change({ userId, feature: 'daily_steps', limit: 2 }));

  assert.deepEqual(await quota(userId), {
    status: 'within',
    limit: 2,
    count: 0,
  });
  await operation(accountId);
  assert.deepEqual(await quota(userId), {
    status: 'within',
    limit: 2,
    count: 1,
  });
  await operation(accountId);

  const exhausted = await quota(userId);
  const { rows } = await t.admin.query<{ ends: Date }>(
    `select ((${TODAY} + 1)::timestamp at time zone 'Europe/Vilnius') as ends`,
  );
  assert.deepEqual(exhausted, {
    status: 'denied',
    reason: 'quota_exhausted',
    limit: 2,
    count: 2,
    dayEndsAt: must(rows[0]).ends.toISOString(),
  });

  await set(
    change({ userId, feature: 'daily_steps', held: false, expectedVersion: 1 }),
  );
  assert.deepEqual(await quota(userId), {
    status: 'denied',
    reason: 'feature_not_held',
  });
  assert.deepEqual(await quota(userId, 'live_writing'), {
    status: 'denied',
    reason: 'invalid_input',
  });
});

test('ENT-3 a limit of zero admits no step', async () => {
  const userId = user();
  await set(change({ userId, feature: 'daily_steps', limit: 0 }));
  const result = await quota(userId);
  assert.equal(result.status === 'denied' && result.reason, 'quota_exhausted');
});

test("ENT-4 the count is today's live operations of the user, not failed ones; the limit is the account's or the default", async () => {
  const userId = user();
  const accountId = await usageAccount(userId);
  const otherAccount = await usageAccount(user());
  await operation(accountId);
  await operation(accountId, { outcome: 'delivered' });
  await operation(accountId, { outcome: 'failed' });
  await operation(accountId, { mode: 'scripted' });
  await operation(accountId, { daysAgo: 1 });
  await operation(otherAccount);

  assert.deepEqual(await quota(userId), {
    status: 'within',
    limit: DEFAULT_DAILY_STEPS,
    count: 2,
  });
  await set(change({ userId, feature: 'daily_steps', limit: 5 }));
  assert.deepEqual(await quota(userId), {
    status: 'within',
    limit: 5,
    count: 2,
  });
  await set(
    change({ userId, feature: 'daily_steps', limit: null, expectedVersion: 1 }),
  );
  assert.deepEqual(await quota(userId), {
    status: 'within',
    limit: DEFAULT_DAILY_STEPS,
    count: 2,
  });
  // A user with no Usage account has started no steps.
  assert.deepEqual(await quota(user()), {
    status: 'within',
    limit: DEFAULT_DAILY_STEPS,
    count: 0,
  });
});

test('ENT-6 ENT-12 setFeature versions each change and records it; a stale version changes nothing', async () => {
  const userId = user();
  const first = change({ userId, feature: 'daily_steps', limit: 10 });
  assert.deepEqual(await set(first), { status: 'updated', version: 1 });
  assert.deepEqual(
    await set(
      change({
        userId,
        feature: 'daily_steps',
        limit: 20,
        expectedVersion: null,
      }),
    ),
    { status: 'denied', reason: 'version_mismatch' },
  );
  assert.deepEqual(
    await set(
      change({ userId, feature: 'daily_steps', limit: 20, expectedVersion: 7 }),
    ),
    { status: 'denied', reason: 'version_mismatch' },
  );
  assert.deepEqual(
    await set(
      change({
        userId,
        feature: 'daily_steps',
        limit: null,
        expectedVersion: 1,
      }),
    ),
    { status: 'updated', version: 2 },
  );

  const rows = await changeRows(userId);
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((r) => [
      r.id,
      r.feature,
      r.version,
      r.previous_held,
      r.previous_limit,
      r.held,
      r.daily_limit,
      r.operator_id,
      r.reason,
    ]),
    [
      [
        first.changeId,
        'daily_steps',
        1,
        true,
        DEFAULT_DAILY_STEPS,
        true,
        10,
        'operator-1',
        'closed access',
      ],
      [
        must(rows[1]).id,
        'daily_steps',
        2,
        true,
        10,
        true,
        null,
        'operator-1',
        'closed access',
      ],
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

test('ENT-8 a limit on a boolean feature is invalid_input', async () => {
  const userId = user();
  assert.deepEqual(await set(change({ userId, limit: 3 })), {
    status: 'denied',
    reason: 'invalid_input',
  });
  assert.deepEqual(await changeRows(userId), []);
});

test('ENT-9 a change touches only its own account and feature', async () => {
  const userId = user();
  const other = user();
  await set(change({ userId: other }));
  await set(change({ userId }));
  await set(change({ userId, feature: 'daily_steps', held: false }));
  assert.deepEqual(await check(other, 'live_writing'), { status: 'held' });
  assert.deepEqual(await check(other, 'daily_steps'), { status: 'held' });
  assert.deepEqual(await check(userId, 'live_writing'), { status: 'held' });
});

test('ENT-10 readFeatures shows each feature with its source, limit, version and last change', async () => {
  const userId = user();
  await set(
    change({ userId, feature: 'daily_steps', limit: 7, reason: 'heavy use' }),
  );
  const [live, stepsView] = featuresOf(await read(userId));
  assert.deepEqual(live, {
    feature: 'live_writing',
    kind: 'boolean',
    held: false,
    source: 'default',
    limit: null,
    version: null,
    lastChange: null,
  });
  const steps = must(stepsView, 'the daily_steps view');
  assert.equal(steps.source, 'operator');
  assert.equal(steps.held, true);
  assert.equal(steps.limit, 7);
  assert.equal(steps.version, 1);
  assert.equal(steps.lastChange?.operator, 'operator-1');
  assert.equal(steps.lastChange.reason, 'heavy use');
  assert.match(steps.lastChange.at, /^\d{4}-\d\d-\d\dT.*Z$/);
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
    change({ userId, feature: 'daily_steps', limit: -1 }),
    change({ userId, feature: 'daily_steps', limit: 100_001 }),
    change({ userId, feature: 'daily_steps', limit: 1.5 }),
    change({ userId, expectedVersion: 0 }),
  ];
  for (const input of cases) {
    assert.deepEqual(
      await set(input),
      invalid,
      JSON.stringify(input).slice(0, 80),
    );
  }
  assert.deepEqual(
    await set(
      change({
        userId,
        feature: 'daily_steps',
        limit: 100_000,
        reason: 'r'.repeat(1000),
      }),
    ),
    { status: 'updated', version: 1 },
  );
  assert.equal((await changeRows(userId)).length, 1);
  assert.deepEqual(await check('', 'live_writing'), invalid);
  assert.deepEqual(await quota('u'.repeat(257)), invalid);
  assert.deepEqual(await read(''), invalid);
});
