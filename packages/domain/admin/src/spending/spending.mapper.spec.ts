import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMMAND_ID, ID } from '../../test/fixtures/operator.js';
import { toFreezeInput, toLimitInput } from './spending.mapper.js';

const command = {
  targetUserId: 'player',
  commandId: COMMAND_ID,
  mode: 'scripted' as const,
  accountId: null,
  expectedVersion: '3',
  limitMicrousd: '9223372036854775807',
  reason: 'why',
};

test('AD-12 AD-13 AD-27 a command sets one account’s lifetime limit in one mode, exactly, by the operator for the reason', () => {
  assert.deepEqual(toLimitInput(command, ID, 'staff'), {
    changeId: COMMAND_ID,
    mode: 'scripted',
    accountId: ID,
    window: 'lifetime',
    amountMicrousd: 9223372036854775807n,
    expectedVersion: 3,
    operatorId: 'staff',
    reason: 'why',
  });
  assert.equal(
    toLimitInput({ ...command, expectedVersion: null }, ID, 'staff')
      .expectedVersion,
    null,
  );
});

test('AD-16 AD-27 a freeze change names the account, or none for the platform, and no amount', () => {
  const body = { frozen: false, expectedVersion: '2', reason: 'why' };
  const freeze = {
    changeId: COMMAND_ID,
    accountId: ID,
    frozen: false,
    expectedVersion: 2,
    operatorId: 'staff',
    reason: 'why',
  };
  const target = { userId: 'player', accountId: ID };
  assert.deepEqual(
    toFreezeInput({ target, commandId: COMMAND_ID, body }, 'staff'),
    freeze,
  );
  assert.deepEqual(
    toFreezeInput(
      {
        target: null,
        commandId: COMMAND_ID,
        body: { ...body, expectedVersion: null },
      },
      'staff',
    ),
    { ...freeze, accountId: null, expectedVersion: null },
  );
});
