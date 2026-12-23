import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideRoleChange, GRANT_KINDS, isLastOwner } from './grant.rules.js';

test('DC-3 giving a role says whether the membership is added, changed or already held', () => {
  assert.equal(decideRoleChange(undefined, 'reader'), 'grant-added');
  assert.equal(decideRoleChange('reader', 'editor'), 'grant-role-changed');
  assert.equal(decideRoleChange('owner', 'reader'), 'grant-role-changed');
  for (const role of ['owner', 'editor', 'reader'] as const) {
    assert.equal(decideRoleChange(role, role), 'grant-unchanged', role);
  }
});

test('DC-3 DC-4 a membership receipt records one of four outcomes', () => {
  assert.deepEqual([...GRANT_KINDS].sort(), [
    'grant-added',
    'grant-revoked',
    'grant-role-changed',
    'grant-unchanged',
  ]);
});

test('DC-7 one owner is the last; two are not', () => {
  assert.equal(isLastOwner(0), true);
  assert.equal(isLastOwner(1), true);
  assert.equal(isLastOwner(2), false);
});
