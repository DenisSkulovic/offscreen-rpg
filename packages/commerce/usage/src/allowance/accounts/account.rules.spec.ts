import { expect, test } from 'vitest';
import {
  freezeRefusal,
  payerRefusal,
  replayedFreeze,
} from './account.rules.js';
import type { SetFreezeInput } from './account.schema.js';

const ACCOUNT = '00000000-0000-4000-8000-000000000001';

/** The record of `makeFreeze()`, which gave version 2. */
const RECORDED = {
  accountId: ACCOUNT,
  frozen: true,
  version: 2,
  operatorId: 'operator',
  reason: 'why',
};

function makeFreeze(changes: Partial<SetFreezeInput> = {}): SetFreezeInput {
  return {
    changeId: 'change',
    accountId: ACCOUNT,
    frozen: true,
    expectedVersion: 1,
    operatorId: 'operator',
    reason: 'why',
    ...changes,
  };
}

test('USG-69 a change identity never used has no earlier answer', () => {
  expect(replayedFreeze(undefined, makeFreeze())).toBeUndefined();
});

test.each([
  { of: 'a later', recorded: RECORDED, expectedVersion: 1, version: 2 },
  {
    of: 'the first',
    recorded: { ...RECORDED, version: 1 },
    expectedVersion: null,
    version: 1,
  },
])(
  'USG-192 USG-261 a repeat of $of freeze change answers with the version it gave',
  ({ recorded, expectedVersion, version }) => {
    const replay = replayedFreeze(recorded, makeFreeze({ expectedVersion }));

    expect(replay).toStrictEqual({ kind: 'existing', version });
  },
);

test.each([
  { field: 'account', change: { accountId: null } },
  { field: 'state', change: { frozen: false } },
  { field: 'version (2)', change: { expectedVersion: 2 } },
  { field: 'version (none)', change: { expectedVersion: null } },
  { field: 'operator', change: { operatorId: 'another' } },
  { field: 'reason', change: { reason: 'another' } },
])(
  'USG-193 a recorded change identity with another $field is a conflict',
  ({ change }) => {
    expect(replayedFreeze(RECORDED, makeFreeze(change))).toStrictEqual({
      kind: 'conflict',
    });
  },
);

test.each([
  { when: 'none, where nothing was recorded', version: null },
  { when: 'the current one', version: 1 },
])('USG-69 a freeze change that names $when is accepted', ({ version }) => {
  const refusal = freezeRefusal(makeFreeze({ expectedVersion: version }), {
    subjectExists: true,
    currentVersion: version,
  });

  expect(refusal).toBeUndefined();
});

test.each([
  { when: 'none, though one was recorded', expected: null, current: 1 },
  { when: 'one, where nothing was recorded', expected: 1, current: null },
  { when: 'an earlier one', expected: 1, current: 2 },
  { when: 'a later one', expected: 2, current: 1 },
])(
  'USG-191 a freeze change that names $when is refused',
  ({ expected, current }) => {
    const refusal = freezeRefusal(makeFreeze({ expectedVersion: expected }), {
      subjectExists: true,
      currentVersion: current,
    });

    expect(refusal).toBe('version_mismatch');
  },
);

test('USG-194 a freeze change of an account that does not exist is refused', () => {
  const refusal = freezeRefusal(makeFreeze({ expectedVersion: null }), {
    subjectExists: false,
    currentVersion: null,
  });

  expect(refusal).toBe('account_missing');
});

test.each([
  { payer: 'an account that is not frozen', frozen: false, refusal: undefined },
  { payer: 'a frozen account', frozen: true, refusal: 'frozen' },
])('USG-70 $payer gets the refusal $refusal', ({ frozen, refusal }) => {
  expect(payerRefusal({ exists: true, frozen })).toBe(refusal);
});

test('USG-13 a missing account is refused as missing, before any freeze', () => {
  expect(payerRefusal({ exists: false, frozen: true })).toBe('payer_missing');
});
