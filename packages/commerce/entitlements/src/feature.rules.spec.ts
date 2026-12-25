import { expect, test } from 'vitest';

import { makeRecord, makeState } from '../test/fixtures/rows.js';
import { boundedText, isHeld, isSameChange } from './feature.rules.js';
import type { Change } from './feature.schema.js';

const CHANGE: Change = {
  changeId: '00000000-0000-4000-8000-000000000001',
  userId: 'user-1',
  feature: 'live_writing',
  held: true,
  expectedVersion: null,
  operator: 'operator-1',
  reason: 'closed access',
};

test.each([
  { after: 'a granting change', state: makeState({ held: true }), held: true },
  {
    after: 'a revoking change',
    state: makeState({ held: false }),
    held: false,
  },
  { after: 'no change', state: undefined, held: false },
])('ENT-2 ENT-23 a feature after $after is held: $held', ({ state, held }) => {
  expect(isHeld('live_writing', state)).toBe(held);
});

test('ENT-7 the record of this input at this version is the same change', () => {
  expect(isSameChange(makeRecord(), CHANGE)).toBe(true);
});

test.each([
  { field: 'user', record: makeRecord({ userId: 'user-2' }) },
  { field: 'feature', record: makeRecord({ feature: 'other' }) },
  { field: 'version', record: makeRecord({ version: 2 }) },
  { field: 'state', record: makeRecord({ held: false }) },
  { field: 'operator', record: makeRecord({ operatorId: 'operator-2' }) },
  { field: 'reason', record: makeRecord({ reason: 'other' }) },
])('ENT-27 a record with another $field is another change', ({ record }) => {
  expect(isSameChange(record, CHANGE)).toBe(false);
});

test.each([
  { value: '', accepted: false },
  { value: 'x', accepted: true },
  { value: 'xxxx', accepted: true },
  { value: 'xxxxx', accepted: false },
  { value: 'éé', accepted: true },
  { value: 'ééx', accepted: false },
])(
  'ENT-17 "$value" as a text of 1 to 4 UTF-8 bytes is accepted: $accepted',
  ({ value, accepted }) => {
    expect(boundedText(4).safeParse(value).success).toBe(accepted);
  },
);
