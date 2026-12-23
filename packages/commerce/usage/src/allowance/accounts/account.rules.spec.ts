// Specification: whether a payer may spend and whether a change of a freeze is recorded (USG-13,
// USG-69, USG-70), decided from plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  freezeRefusal,
  payerRefusal,
  replayedFreeze,
} from './account.rules.js';

const ACCOUNT = '00000000-0000-4000-8000-000000000001';

const freeze = {
  changeId: 'change',
  accountId: ACCOUNT,
  frozen: true,
  expectedVersion: 1,
  operatorId: 'operator',
  reason: 'why',
};

test('USG-69 a repeated freeze identity answers with its version, or conflicts with any other input', () => {
  const { changeId: _id, expectedVersion: _expected, ...facts } = freeze;
  const held = { ...facts, version: 2 };
  assert.equal(replayedFreeze(undefined, freeze), undefined);
  assert.deepEqual(replayedFreeze(held, freeze), {
    status: 'existing',
    version: 2,
  });
  for (const other of [
    { accountId: null },
    { frozen: false },
    { expectedVersion: 2 },
    { expectedVersion: null },
    { operatorId: 'another' },
    { reason: 'another' },
  ]) {
    assert.deepEqual(
      replayedFreeze(held, { ...freeze, ...other }),
      { status: 'conflict' },
      Object.keys(other).join(),
    );
  }
});

test('USG-69 a freeze changes only an existing account, against its current version', () => {
  const refusal = (
    expectedVersion: number | null,
    currentVersion: number | null,
    subjectExists = true,
  ) =>
    freezeRefusal(
      { ...freeze, expectedVersion },
      { subjectExists, currentVersion },
    );
  assert.equal(refusal(null, null), undefined);
  assert.equal(refusal(1, 1), undefined);
  assert.equal(refusal(null, 1), 'version_mismatch');
  assert.equal(refusal(1, null), 'version_mismatch');
  assert.equal(refusal(1, 2), 'version_mismatch');
  assert.equal(refusal(null, null, false), 'account_missing');
});

test('USG-13 USG-70 a missing account and then a freeze refuse spending', () => {
  assert.equal(payerRefusal({ exists: true, frozen: false }), undefined);
  assert.equal(payerRefusal({ exists: true, frozen: true }), 'frozen');
  assert.equal(payerRefusal({ exists: false, frozen: true }), 'payer_missing');
});
