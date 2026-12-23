import assert from 'node:assert/strict';
import test from 'node:test';

import { changeRow, stateRow } from '../test/fixtures/rows.js';
import { boundedText, denied, isHeld, isSameChange } from './feature.rules.js';
import type { Change } from './feature.schema.js';

const change: Change = {
  changeId: '00000000-0000-4000-8000-000000000001',
  userId: 'user-1',
  feature: 'live_writing',
  held: true,
  expectedVersion: null,
  operator: 'operator-1',
  reason: 'closed access',
};

test('ENT-2 the last change decides; a feature never changed is held by no account', () => {
  assert.equal(isHeld('live_writing', stateRow({ held: true })), true);
  assert.equal(isHeld('live_writing', stateRow({ held: false })), false);
  assert.equal(isHeld('live_writing', null), false);
});

test('ENT-2 a refusal carries its reason and nothing else', () => {
  assert.deepEqual(denied('feature_not_held'), {
    status: 'denied',
    reason: 'feature_not_held',
  });
});

test('ENT-7 the record of this input at this version is the same change', () => {
  assert.equal(isSameChange(changeRow(), change, 1), true);
});

test('ENT-7 a record that differs in any part of the input or the version is another change', () => {
  for (const values of [
    { userId: 'user-2' },
    { feature: 'daily_steps' },
    { version: 2 },
    { held: false },
    { operatorId: 'operator-2' },
    { reason: 'other' },
  ]) {
    assert.equal(
      isSameChange(changeRow(values), change, 1),
      false,
      JSON.stringify(values),
    );
  }
});

test('ENT-17 a text is 1 to the maximum in UTF-8 bytes', () => {
  const text = boundedText(4);
  for (const value of ['x', 'xxxx', 'éé']) {
    assert.equal(text.safeParse(value).success, true, value);
  }
  for (const value of ['', 'xxxxx', 'ééx']) {
    assert.equal(text.safeParse(value).success, false, value);
  }
});
