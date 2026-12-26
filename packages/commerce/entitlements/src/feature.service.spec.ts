import type { ExpectedStatement, ScriptedAnswer } from '@offscreen/db/testing';
import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';

import { CHANGE_ID, makeChange } from '../test/fixtures/rows.js';
import { FeatureRepository } from './feature.repository.js';
import type { SetFeatureInput } from './feature.schema.js';
import { FeatureService } from './feature.service.js';

const LOOKUP = { userId: 'user-1', feature: 'live_writing' };
const MOMENT = '2026-12-01T00:00:00Z';
const LOST = new Error('connection lost');
const NO_RECORD = makeRecordRead([]);
const STATE_LOCK = /^select .* from "entitlement_feature" where .* for update/;

/** The stored state of the feature, as the database returns it. */
function makeStateRow(changes: Record<string, unknown> = {}) {
  return {
    user_id: 'user-1',
    feature: 'live_writing',
    held: true,
    version: 1,
    updated_at: MOMENT,
    ...changes,
  };
}

/** The stored record of `makeChange()`, as the database returns it. */
function makeRecordRow(changes: Record<string, unknown> = {}) {
  return {
    id: CHANGE_ID,
    user_id: 'user-1',
    feature: 'live_writing',
    version: 1,
    previous_held: false,
    held: true,
    operator_id: 'operator-1',
    reason: 'closed access',
    changed_at: MOMENT,
    ...changes,
  };
}

/** The look for a record of the change identity. */
function makeRecordRead(answer: ScriptedAnswer, times = 1): ExpectedStatement {
  return {
    statement: /^select .* from "entitlement_change" where/,
    answer,
    times,
  };
}

function makeStateRead(answer: ScriptedAnswer): ExpectedStatement {
  return {
    statement: /^select .* from "entitlement_feature" where/,
    values: ['user-1', 'live_writing'],
    answer,
    times: 1,
  };
}

function makeFeaturesRead(answer: ScriptedAnswer): ExpectedStatement {
  return {
    statement: /from "entitlement_feature" inner join "entitlement_change"/,
    values: ['user-1'],
    answer,
    times: 1,
  };
}

/** The first state of the feature; no row comes back when another call made one. */
function makeFirstState(answer: ScriptedAnswer): ExpectedStatement {
  return {
    statement: /^insert into "entitlement_feature".*on conflict do nothing/,
    answer,
    times: 1,
  };
}

/** The record of a change; no row comes back when the change identity is taken. */
function makeRecordInsert(
  previousHeld: boolean,
  answer: ScriptedAnswer = [{ id: CHANGE_ID }],
): ExpectedStatement {
  return {
    statement:
      /^insert into "entitlement_change".*on conflict \("id"\) do nothing/,
    values: [CHANGE_ID, 'user-1', previousHeld, 'operator-1', 'closed access'],
    answer,
    times: 1,
  };
}

function setup(script: readonly ExpectedStatement[] = []) {
  const { db, statements } = scriptedDatabase(script);
  const featureService = new FeatureService(new FeatureRepository());
  return {
    featureService,
    db,
    listStatements: () =>
      statements.map(({ text }) => text.replace(/ sp\d+$/, '')),
    setFeature: async (change: SetFeatureInput) =>
      await db.transaction(
        async (tx) => await featureService.setFeature(tx, change),
      ),
  };
}

test.each([
  { when: 'the last change granted it', rows: [makeStateRow()] },
  { when: 'it was never changed', rows: [] },
])(
  'ENT-2 ENT-24 ENT-34 a feature gets no refusal when $when, from one read',
  async ({ rows }) => {
    const { featureService, db } = setup([makeStateRead(rows)]);

    const refusal = await featureService.checkFeature(db, LOOKUP);

    expect(refusal).toBeUndefined();
  },
);

test('ENT-23 ENT-35 a feature the last change revoked is refused', async () => {
  const { featureService, db } = setup([
    makeStateRead([makeStateRow({ held: false })]),
  ]);

  const refusal = await featureService.checkFeature(db, LOOKUP);

  expect(refusal).toStrictEqual({ kind: 'refused', code: 'feature_not_held' });
});

test.each([
  { field: 'feature', lookup: { ...LOOKUP, feature: 'other' } },
  { field: 'user', lookup: { ...LOOKUP, userId: '' } },
])(
  'ENT-22 ENT-36 a check with a $field outside its bounds is refused before any read',
  async ({ lookup }) => {
    const { featureService, db, listStatements } = setup();

    const refusal = await featureService.checkFeature(db, lookup);

    expect(refusal).toStrictEqual({ kind: 'refused', code: 'invalid_input' });
    expect(listStatements()).toStrictEqual([]);
  },
);

test('ENT-14 a check whose state cannot be read rejects', async () => {
  const { featureService, db } = setup([makeStateRead(LOST)]);

  const check = featureService.checkFeature(db, LOOKUP);

  await expect(check).rejects.toMatchObject({ cause: LOST });
});

test('ENT-10 ENT-24 an account never changed sees the catalog from the default, from one read', async () => {
  const { featureService, db } = setup([makeFeaturesRead([])]);

  const read = await featureService.readFeatures(db, { userId: 'user-1' });

  expect(read).toStrictEqual({
    kind: 'features',
    features: [
      {
        feature: 'live_writing',
        kind: 'boolean',
        held: true,
        source: 'default',
        version: undefined,
        lastChange: undefined,
      },
    ],
  });
});

test('ENT-10 a changed feature shows its state and its last change', async () => {
  const joined = [
    ...Object.values(makeStateRow({ version: 2 })),
    ...Object.values(makeRecordRow({ version: 2 })),
  ].map((value, column) => [`c${String(column)}`, value]);
  const { featureService, db } = setup([
    makeFeaturesRead([Object.fromEntries(joined)]),
  ]);

  const read = await featureService.readFeatures(db, { userId: 'user-1' });

  expect(read).toStrictEqual({
    kind: 'features',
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
          at: new Date(MOMENT),
        },
      },
    ],
  });
});

test('ENT-36 a read for a user outside the bounds is refused before any read', async () => {
  const { featureService, db, listStatements } = setup();

  const read = await featureService.readFeatures(db, { userId: '' });

  expect(read).toStrictEqual({ kind: 'refused', code: 'invalid_input' });
  expect(listStatements()).toStrictEqual([]);
});

test('ENT-14 a read whose state cannot be read rejects', async () => {
  const { featureService, db } = setup([makeFeaturesRead(LOST)]);

  const read = featureService.readFeatures(db, { userId: 'user-1' });

  await expect(read).rejects.toMatchObject({ cause: LOST });
});

test('ENT-6 ENT-12 ENT-32 ENT-33 a first change adds the state and records the default it replaced', async () => {
  const { setFeature, listStatements } = setup([
    NO_RECORD,
    makeFirstState([{ version: 1 }]),
    makeRecordInsert(true),
  ]);

  const result = await setFeature(makeChange());

  expect(result).toStrictEqual({ kind: 'updated', version: 1 });
  expect(listStatements()).toStrictEqual([
    'begin',
    expect.stringMatching(/^select .* from "entitlement_change"/),
    'savepoint',
    expect.stringMatching(/^insert into "entitlement_feature"/),
    expect.stringMatching(/^insert into "entitlement_change"/),
    'release savepoint',
    'commit',
  ]);
});

test('ENT-6 ENT-12 ENT-16 ENT-33 a later change locks the state, moves it and records what it replaced', async () => {
  const { setFeature, listStatements } = setup([
    NO_RECORD,
    { statement: STATE_LOCK, answer: [makeStateRow()], times: 1 },
    {
      statement: /^update "entitlement_feature" set/,
      values: [false, 2, 'user-1', 'live_writing'],
      times: 1,
    },
    makeRecordInsert(true),
  ]);

  const result = await setFeature(
    makeChange({ held: false, expectedVersion: 1 }),
  );

  expect(result).toStrictEqual({ kind: 'updated', version: 2 });
  expect(listStatements()).toStrictEqual([
    'begin',
    expect.stringMatching(/^select .* from "entitlement_change"/),
    'savepoint',
    expect.stringMatching(STATE_LOCK),
    expect.stringMatching(/^update "entitlement_feature"/),
    expect.stringMatching(/^insert into "entitlement_change"/),
    'release savepoint',
    'commit',
  ]);
});

test.each([
  {
    when: 'none, of a feature already changed',
    expectedVersion: null,
    state: makeFirstState([]),
  },
  {
    when: 'an earlier one',
    expectedVersion: 1,
    state: {
      statement: STATE_LOCK,
      answer: [makeStateRow({ version: 3 })],
      times: 1,
    },
  },
  {
    when: 'a later one',
    expectedVersion: 7,
    state: { statement: STATE_LOCK, answer: [makeStateRow()], times: 1 },
  },
  {
    when: 'one of a feature never changed',
    expectedVersion: 1,
    state: { statement: STATE_LOCK, answer: [], times: 1 },
  },
])(
  'ENT-25 a change that names $when is refused and records nothing',
  async ({ expectedVersion, state }) => {
    const { setFeature } = setup([makeRecordRead([], 2), state]);

    const result = await setFeature(makeChange({ expectedVersion }));

    expect(result).toStrictEqual({ kind: 'refused', code: 'version_mismatch' });
  },
);

test('ENT-7 a repeated change gets the version it gave, and moves nothing', async () => {
  const { setFeature } = setup([makeRecordRead([makeRecordRow()])]);

  const result = await setFeature(makeChange());

  expect(result).toStrictEqual({ kind: 'existing', version: 1 });
});

test.each([
  { field: 'user', record: { user_id: 'user-2' } },
  { field: 'version', record: { version: 2 } },
  { field: 'state', record: { held: false } },
  { field: 'operator', record: { operator_id: 'operator-2' } },
  { field: 'reason', record: { reason: 'other' } },
])(
  'ENT-27 a change identity recorded with another $field is a conflict',
  async ({ record }) => {
    const { setFeature } = setup([makeRecordRead([makeRecordRow(record)])]);

    const result = await setFeature(makeChange());

    expect(result).toStrictEqual({ kind: 'conflict' });
  },
);

test('ENT-28 a repeat recorded while this call ran gets the answer of a repeat', async () => {
  const { setFeature } = setup([
    NO_RECORD,
    makeFirstState([]),
    makeRecordRead([makeRecordRow()]),
  ]);

  const result = await setFeature(makeChange());

  expect(result).toStrictEqual({ kind: 'existing', version: 1 });
});

test('ENT-12 ENT-27 a change identity taken meanwhile undoes the state and answers from its record', async () => {
  const { setFeature, listStatements } = setup([
    NO_RECORD,
    makeFirstState([{ version: 1 }]),
    makeRecordInsert(true, []),
    makeRecordRead([makeRecordRow({ reason: 'other' })]),
  ]);

  const result = await setFeature(makeChange());

  expect(result).toStrictEqual({ kind: 'conflict' });
  expect(listStatements()).toContain('rollback to savepoint');
});

test('ENT-27 a taken change identity whose record cannot be seen is a conflict', async () => {
  const { setFeature } = setup([
    makeRecordRead([], 2),
    makeFirstState([{ version: 1 }]),
    makeRecordInsert(true, []),
  ]);

  const result = await setFeature(makeChange());

  expect(result).toStrictEqual({ kind: 'conflict' });
});

test('ENT-14 a change whose state cannot be written rejects and rolls back', async () => {
  const { setFeature, listStatements } = setup([
    NO_RECORD,
    makeFirstState(LOST),
  ]);

  await expect(setFeature(makeChange())).rejects.toMatchObject({ cause: LOST });

  expect(listStatements().at(-1)).toBe('rollback');
});

test.each([
  { field: 'change identity', part: { changeId: 'change-1' } },
  { field: 'user', part: { userId: 'é'.repeat(129) } },
  { field: 'operator', part: { operator: '' } },
  { field: 'reason', part: { reason: 'x'.repeat(1001) } },
  { field: 'version', part: { expectedVersion: 0 } },
  { field: 'feature', part: { feature: 'other' } },
])(
  'ENT-22 ENT-36 a change with a $field outside its bounds is refused before any statement',
  async ({ part }) => {
    const { setFeature, listStatements } = setup();

    const result = await setFeature(makeChange(part));

    expect(result).toStrictEqual({ kind: 'refused', code: 'invalid_input' });
    expect(listStatements()).toStrictEqual(['begin', 'commit']);
  },
);
