import assert from 'node:assert/strict';
import { test } from 'vitest';

import {
  scriptedDatabase,
  type ExpectedStatement,
  type ScriptedAnswer,
} from '@offscreen/db/testing';

import { FeatureRepository } from './feature.repository.js';
import { FeatureService } from './feature.service.js';
import type { SetFeatureInput } from './feature.schema.js';

// The service over its real repository and a scripted database: which rows are written, in
// what order, and what each call answers. The locks are in test/integration.
const features = new FeatureService(new FeatureRepository());

const CHANGE_ID = '00000000-0000-4000-8000-000000000001';
const input: SetFeatureInput = {
  changeId: CHANGE_ID,
  userId: 'user-1',
  feature: 'live_writing',
  held: true,
  expectedVersion: null,
  operator: 'operator-1',
  reason: 'closed access',
};
const lookup = { userId: 'user-1' };
const invalid = { status: 'denied', reason: 'invalid_input' };

/** The call is answered without a statement of its own inside the transaction. */
const outside: readonly (readonly [string, Record<string, unknown>])[] = [
  ['a change identity that is not a UUID', { changeId: 'change-1' }],
  ['an empty user', { userId: '' }],
  ['a user over 256 bytes', { userId: 'é'.repeat(129) }],
  ['an empty operator', { operator: '' }],
  ['a reason over 1,000 bytes', { reason: 'x'.repeat(1001) }],
  ['a version below 1', { expectedVersion: 0 }],
  ['the retired daily_steps feature', { feature: 'daily_steps' }],
  ['an unknown field', { dailyLimit: 200 }],
];

for (const [what, change] of outside) {
  test(`ENT-17 ENT-1 ${what} is invalid_input before the transaction is used`, async () => {
    const { db, statements } = scriptedDatabase();
    const result = await db.transaction((tx) =>
      features.setFeature(tx, { ...input, ...change }),
    );
    assert.deepEqual(result, invalid);
    assert.deepEqual(
      statements.map((s) => s.text),
      ['begin', 'commit'],
    );
  });
}

const recordedRow = (values: Record<string, unknown> = {}) => ({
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
const recorded = (values?: Record<string, unknown>) => ({
  statement: /^select .* from "entitlement_change" where/,
  answer: [recordedRow(values)],
  times: 1,
});
const firstState = (inserted: boolean) => ({
  statement: /^insert into "entitlement_feature".*on conflict do nothing/,
  answer: inserted ? [{ version: 1 }] : [],
  times: 1,
});
const lockedState = (version: number | null) => ({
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
/** Each statement as its verb and table, to show the order of effects. */
const effects = (texts: readonly string[]) =>
  texts.map((text) => {
    const table = /"entitlement_[a-z]+"(?!\.)/.exec(
      text.replace(/^select .*? from /, 'select '),
    )?.[0];
    return table === undefined
      ? text.replace(/ sp\d+$/, '')
      : `${text.split(' ')[0] ?? ''} ${table}`;
  });
const moved = {
  statement: /^update "entitlement_feature" set/,
  values: [false, 2, 'user-1', 'live_writing'],
  times: 1,
};
const record = (previousHeld: boolean, added = true) => ({
  statement:
    /^insert into "entitlement_change".*on conflict \("id"\) do nothing/,
  values: [CHANGE_ID, 'user-1', previousHeld, 'operator-1', 'closed access'],
  answer: added ? [{ id: CHANGE_ID }] : [],
  times: 1,
});

async function set(
  expected: readonly ExpectedStatement[],
  change: SetFeatureInput = input,
) {
  const { db, statements } = scriptedDatabase(expected);
  const result = await db.transaction((tx) => features.setFeature(tx, change));
  return { result, texts: statements.map((s) => s.text) };
}

test('ENT-6 ENT-12 a first change inserts the state and records the default it replaced', async () => {
  const { result, texts } = await set([
    unrecorded(),
    firstState(true),
    record(false),
  ]);
  assert.deepEqual(result, { status: 'updated', version: 1 });
  assert.deepEqual(effects(texts), [
    'begin',
    'select "entitlement_change"',
    'savepoint',
    'insert "entitlement_feature"',
    'insert "entitlement_change"',
    'release savepoint',
    'commit',
  ]);
});

test('ENT-6 ENT-16 a later change locks the state, moves it and records what it replaced', async () => {
  const { result, texts } = await set(
    [unrecorded(), lockedState(1), moved, record(true)],
    { ...input, held: false, expectedVersion: 1 },
  );
  assert.deepEqual(result, { status: 'updated', version: 2 });
  assert.ok(texts.some((t) => t.startsWith('savepoint')));
  assert.deepEqual(effects(texts), [
    'begin',
    'select "entitlement_change"',
    'savepoint',
    'select "entitlement_feature"',
    'update "entitlement_feature"',
    'insert "entitlement_change"',
    'release savepoint',
    'commit',
  ]);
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
    'a version above the current one',
    [unrecorded(2), lockedState(1)],
    { ...input, expectedVersion: 7 },
  ],
  [
    'a version of a feature never changed',
    [unrecorded(2), lockedState(null)],
    { ...input, expectedVersion: 1 },
  ],
] as const) {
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
] as const) {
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
  const { db, statements } = scriptedDatabase([
    unrecorded(),
    { ...firstState(true), answer: broken },
  ]);
  await assert.rejects(
    db.transaction((tx) => features.setFeature(tx, input)),
    causedBy(broken),
  );
  assert.equal(statements.at(-1)?.text, 'rollback');
});

test('ENT-10 an account’s own change shows its operator, reason and time', async () => {
  const { db } = scriptedDatabase([
    {
      statement: /from "entitlement_feature" inner join "entitlement_change"/,
      values: ['user-1'],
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
  assert.deepEqual(await features.readFeatures(db, lookup), {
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

const causedBy = (cause: Error) => (error: unknown) =>
  error instanceof Error && error.cause === cause;

const unreadable = new Error('state unreadable');

/** The account's one state row, or the failure to read it. */
const stateRead = (answer: ScriptedAnswer): ExpectedStatement => ({
  statement: /^select .* from "entitlement_feature" where/,
  values: ['user-1', 'live_writing'],
  answer,
  times: 1,
});
const listRead = (answer: ScriptedAnswer): ExpectedStatement => ({
  statement: /from "entitlement_feature" inner join "entitlement_change"/,
  values: ['user-1'],
  answer,
  times: 1,
});

test('ENT-14 a feature check whose state cannot be read rejects instead of answering from the default', async () => {
  const { db } = scriptedDatabase([stateRead(unreadable)]);
  await assert.rejects(
    features.checkFeature(db, { ...lookup, feature: 'live_writing' }),
    causedBy(unreadable),
  );
});

test('ENT-14 a features read that cannot read the state rejects', async () => {
  const { db } = scriptedDatabase([listRead(unreadable)]);
  await assert.rejects(features.readFeatures(db, lookup), causedBy(unreadable));
});

test('ENT-2 a feature never changed is answered from the catalog default', async () => {
  const { db } = scriptedDatabase([stateRead([])]);
  assert.deepEqual(
    await features.checkFeature(db, { ...lookup, feature: 'live_writing' }),
    { status: 'denied', reason: 'feature_not_held' },
  );
});

test('ENT-2 a granting last change holds the feature', async () => {
  const { db } = scriptedDatabase([
    stateRead([
      {
        user_id: 'user-1',
        feature: 'live_writing',
        held: true,
        version: 1,
        updated_at: '2026-12-01T00:00:00Z',
      },
    ]),
  ]);
  assert.deepEqual(
    await features.checkFeature(db, { ...lookup, feature: 'live_writing' }),
    { status: 'held' },
  );
});

test('ENT-1 daily_steps is retired: naming it is invalid_input before any read', async () => {
  const { db, statements } = scriptedDatabase();
  assert.deepEqual(
    await features.checkFeature(db, { ...lookup, feature: 'daily_steps' }),
    { status: 'denied', reason: 'invalid_input' },
  );
  assert.deepEqual(statements, []);
});

test('ENT-1 ENT-17 a feature outside the catalog or a user outside the bounds is invalid_input before any read', async () => {
  const { db, statements } = scriptedDatabase();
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
  assert.deepEqual(statements, []);
});

test('ENT-10 an account never changed shows the catalog from the default with no version or last change', async () => {
  const { db } = scriptedDatabase([listRead([])]);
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
