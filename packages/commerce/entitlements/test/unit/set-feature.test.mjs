import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';

// The decisions of a change over a scripted database: which rows are written, in what order,
// and what a repeat or a stale version answers. The locks are in test/integration.
const require = createRequire(import.meta.url);
const { createEntitlementServices } = require('@offscreen/entitlements');
const { reads, changes } = createEntitlementServices();

const CHANGE_ID = '00000000-0000-4000-8000-000000000001';
const input = {
  changeId: CHANGE_ID,
  userId: 'user-1',
  feature: 'live_writing',
  held: true,
  expectedVersion: null,
  operator: 'operator-1',
  reason: 'closed access',
};

const recordedRow = (values = {}) => ({
  id: CHANGE_ID,
  user_id: 'user-1',
  feature: 'live_writing',
  version: 1,
  previous_held: false,
  held: true,
  operator_id: 'operator-1',
  reason: 'closed access',
  changed_at: '2026-12-01T00:00:00Z',
  ...values,
});

const unrecorded = (times = 1) => ({
  statement: /^select .* from "entitlement_change" where/,
  times,
});
const recorded = (values) => ({
  statement: /^select .* from "entitlement_change" where/,
  answer: [recordedRow(values)],
  times: 1,
});
const firstState = (inserted) => ({
  statement: /^insert into "entitlement_feature".*on conflict do nothing/,
  answer: inserted ? [{ version: 1 }] : [],
  times: 1,
});
const lockedState = (version) => ({
  statement: /^select .* from "entitlement_feature" where .* for update/,
  answer:
    version === null
      ? []
      : [
          {
            user_id: 'user-1',
            feature: 'live_writing',
            held: true,
            version,
            updated_at: '2026-12-01T00:00:00Z',
          },
        ],
  times: 1,
});
const moved = {
  statement: /^update "entitlement_feature" set/,
  times: 1,
};
const record = (previousHeld, added = true) => ({
  statement:
    /^insert into "entitlement_change".*on conflict \("id"\) do nothing/,
  values: [CHANGE_ID, previousHeld, 'operator-1'],
  answer: added ? [{ id: CHANGE_ID }] : [],
  times: 1,
});

async function set(expected, change = input) {
  const { db, statements } = scriptedDatabase(expected);
  const result = await db.transaction((tx) => changes.setFeature(tx, change));
  return { result, texts: statements.map((s) => s.text) };
}

test('ENT-6 ENT-12 a first change inserts the state and records the default it replaced', async () => {
  const { result } = await set([unrecorded(), firstState(true), record(false)]);
  assert.deepEqual(result, { status: 'updated', version: 1 });
});

test('ENT-6 ENT-16 a later change locks the state, moves it and records what it replaced', async () => {
  const { result, texts } = await set(
    [unrecorded(), lockedState(1), moved, record(true)],
    { ...input, held: false, expectedVersion: 1 },
  );
  assert.deepEqual(result, { status: 'updated', version: 2 });
  assert.ok(texts.some((t) => t.startsWith('savepoint')));
});

for (const [what, expected, change] of [
  [
    'a feature already changed',
    [unrecorded(2), firstState(false)],
    { ...input },
  ],
  [
    'a stale version',
    [unrecorded(2), lockedState(3)],
    { ...input, expectedVersion: 1 },
  ],
  [
    'a version of a feature never changed',
    [unrecorded(2), lockedState(null)],
    { ...input, expectedVersion: 1 },
  ],
]) {
  test(`ENT-6 ${what} is version_mismatch and writes no record`, async () => {
    const { result } = await set(expected, change);
    assert.deepEqual(result, { status: 'denied', reason: 'version_mismatch' });
  });
}

test('ENT-7 a repeated change identity answers existing without moving the state', async () => {
  const { result } = await set([recorded()]);
  assert.deepEqual(result, { status: 'existing', version: 1 });
});

for (const [what, values] of [
  ['user', { user_id: 'user-2' }],
  ['feature', { feature: 'daily_steps' }],
  ['version', { version: 2 }],
  ['state', { held: false }],
  ['operator', { operator_id: 'operator-2' }],
  ['reason', { reason: 'other' }],
]) {
  test(`ENT-7 a change identity reused with a different ${what} is conflict`, async () => {
    const { result } = await set([recorded(values)]);
    assert.deepEqual(result, { status: 'conflict' });
  });
}

test('ENT-7 a repeat recorded while this call ran gives that call’s answer', async () => {
  const { result } = await set([unrecorded(), firstState(false), recorded()]);
  assert.deepEqual(result, { status: 'existing', version: 1 });
});

test('ENT-7 ENT-12 a change identity taken meanwhile rolls the state back and answers from the record', async () => {
  const { result, texts } = await set([
    unrecorded(),
    firstState(true),
    record(false, false),
    recorded({ reason: 'other' }),
  ]);
  assert.deepEqual(result, { status: 'conflict' });
  assert.ok(texts.some((t) => t.startsWith('rollback to savepoint')));
});

test('ENT-7 a taken change identity with no readable record is conflict', async () => {
  const { result } = await set([
    unrecorded(2),
    firstState(true),
    record(false, false),
  ]);
  assert.deepEqual(result, { status: 'conflict' });
});

test('a database error inside the change rejects the call', async () => {
  const broken = new Error('lost');
  const { db } = scriptedDatabase([
    unrecorded(),
    { ...firstState(true), answer: broken },
  ]);
  await assert.rejects(db.transaction((tx) => changes.setFeature(tx, input)));
});

test('ENT-10 an account’s own change shows its operator, reason and time', async () => {
  const { db } = scriptedDatabase([
    {
      statement: /from "entitlement_feature" inner join "entitlement_change"/,
      answer: [
        // A joined row, in select order: the five state columns, then the nine change columns.
        Object.fromEntries(
          [
            'user-1',
            'live_writing',
            true,
            2,
            '2026-12-02T00:00:00Z',
            CHANGE_ID,
            'user-1',
            'live_writing',
            2,
            false,
            true,
            'operator-1',
            'closed access',
            '2026-12-02T00:00:00Z',
          ].map((value, index) => [`c${String(index)}`, value]),
        ),
      ],
      times: 1,
    },
  ]);
  assert.deepEqual(await reads.readFeatures(db, { userId: 'user-1' }), {
    status: 'features',
    features: [
      {
        feature: 'live_writing',
        kind: 'boolean',
        held: true,
        source: 'operator',
        version: 2,
        lastChange: {
          operator: 'operator-1',
          reason: 'closed access',
          at: '2026-12-02T00:00:00.000Z',
        },
      },
    ],
  });
});
