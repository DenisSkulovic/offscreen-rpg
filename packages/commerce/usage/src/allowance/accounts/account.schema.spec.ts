import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setFreezeInput, userInput } from './account.schema.js';

const change = {
  changeId: '00000000-0000-4000-8000-000000000002',
  accountId: '00000000-0000-4000-8000-000000000001',
  frozen: true,
  expectedVersion: null,
  operatorId: 'operator',
  reason: 'why',
};
const accepts = (over: Record<string, unknown>) =>
  setFreezeInput.safeParse({ ...change, ...over }).success;

test('USG-69 a freeze is of an account or the platform, against no version or a positive whole one', () => {
  assert.equal(accepts({}), true);
  assert.equal(accepts({ accountId: null }), true);
  assert.equal(accepts({ accountId: undefined }), false);
  assert.equal(accepts({ expectedVersion: 1 }), true);
  for (const expectedVersion of [0, 1.5, undefined]) {
    assert.equal(accepts({ expectedVersion }), false);
  }
});

test('USG-46 USG-69 a freeze names a UUID change, its operator and reason, and nothing more', () => {
  assert.equal(accepts({ changeId: 'change-1' }), false);
  assert.equal(accepts({ operatorId: '' }), false);
  assert.equal(accepts({ reason: '' }), false);
  assert.equal(accepts({ note: 'more' }), false);
});

test('USG-46 a user is named by 1 to 256 bytes', () => {
  assert.equal(userInput.safeParse('u'.repeat(256)).success, true);
  assert.equal(userInput.safeParse('u'.repeat(257)).success, false);
  assert.equal(userInput.safeParse('').success, false);
});
