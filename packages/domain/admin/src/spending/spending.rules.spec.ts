import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMMAND_ID, ID } from '../../test/fixtures/operator.js';
import {
  ALLOWANCE_REFUSALS,
  decideChangeResult,
  findFailureCode,
  FREEZE_REFUSALS,
  parseAllowanceCommand,
  parseFreezeCommand,
  parsePlatformFreezeCommand,
} from './spending.rules.js';

const allowance = {
  targetUserId: 'player',
  commandId: COMMAND_ID,
  mode: 'live' as const,
  accountId: ID,
  expectedVersion: '1',
  limitMicrousd: '5',
  reason: 'why',
};
const body = { frozen: true, expectedVersion: null, reason: 'why' };
const freeze = {
  ...body,
  targetUserId: 'player',
  commandId: COMMAND_ID,
  accountId: ID,
};

test('AD-12 AD-14 a valid command keeps its target, command ID and body', () => {
  assert.deepEqual(parseAllowanceCommand(allowance), allowance);
  assert.deepEqual(parseFreezeCommand(freeze), {
    target: { userId: 'player', accountId: ID },
    commandId: COMMAND_ID,
    body,
  });
  assert.deepEqual(
    parsePlatformFreezeCommand({ ...body, commandId: COMMAND_ID }),
    { target: null, commandId: COMMAND_ID, body },
  );
});

test('AD-12 a command ID that is no lowercase UUID, or a bad body, is not a command', () => {
  const badId = COMMAND_ID.toUpperCase();
  assert.equal(
    parseAllowanceCommand({ ...allowance, commandId: badId }),
    undefined,
  );
  assert.equal(parseAllowanceCommand({ ...allowance, reason: ' ' }), undefined);
  assert.equal(parseFreezeCommand({ ...freeze, commandId: 'x' }), undefined);
  assert.equal(parseFreezeCommand({ ...freeze, accountId: 'x' }), undefined);
  assert.equal(
    parsePlatformFreezeCommand({ ...body, commandId: badId }),
    undefined,
  );
  // The platform command names no account.
  assert.equal(
    Reflect.apply(parsePlatformFreezeCommand, undefined, [
      { ...body, commandId: COMMAND_ID, accountId: ID },
    ]),
    undefined,
  );
});

const changes = {
  allowance: {
    refusals: ALLOWANCE_REFUSALS,
    conflictCode: 'allowance_command_conflict',
  },
  freeze: {
    refusals: FREEZE_REFUSALS,
    conflictCode: 'freeze_command_conflict',
  },
} as const;

test('AD-15 AD-16 every Usage refusal has its answer for each kind of change', () => {
  for (const [kind, reason, expected] of [
    ['allowance', 'version_mismatch', 'allowance_revision_mismatch'],
    ['allowance', 'account_missing', 'allowance_unavailable'],
    ['allowance', 'invalid_input', 'invalid_request'],
    ['allowance', 'busy', 'unavailable'],
    ['allowance', 'transaction_failed', 'unavailable'],
    ['allowance', 'limit_bound', 'outcome_unknown'],
    ['freeze', 'version_mismatch', 'freeze_revision_mismatch'],
    ['freeze', 'account_missing', 'not_available'],
    ['freeze', 'invalid_input', 'invalid_request'],
    ['freeze', 'busy', 'unavailable'],
    ['freeze', 'transaction_failed', 'unavailable'],
    ['freeze', 'frozen', 'outcome_unknown'],
  ] as const) {
    assert.deepEqual(
      decideChangeResult(changes[kind], { status: 'denied', reason }),
      { ok: false, code: expected },
      `${kind} ${reason}`,
    );
  }
});

test('AD-14 AD-15 a saved change, a replay, a conflict and an unknown commit', () => {
  const decide = (answer: Parameters<typeof decideChangeResult>[1]) =>
    decideChangeResult(changes.freeze, answer);
  const receipt = (status: string) => ({
    ok: true,
    value: { status, version: '4' },
  });
  assert.deepEqual(decide({ status: 'set', version: 4 }), receipt('applied'));
  assert.deepEqual(
    decide({
      status: 'committed',
      value: { status: 'existing', version: 4 },
    }),
    receipt('sameCommand'),
  );
  assert.deepEqual(decide({ status: 'retired', version: 4 }), {
    ok: false,
    code: 'outcome_unknown',
  });
  assert.deepEqual(decide({ status: 'conflict' }), {
    ok: false,
    code: 'freeze_command_conflict',
  });
  assert.deepEqual(
    decideChangeResult(changes.allowance, { status: 'conflict' }),
    { ok: false, code: 'allowance_command_conflict' },
  );
  assert.deepEqual(decide({ status: 'commitUnknown' }), {
    ok: false,
    code: 'outcome_unknown',
  });
});

test('AD-31 only busy, a failed transaction and an unknown commit are logged as failures', () => {
  assert.equal(findFailureCode({ status: 'commitUnknown' }), 'commit_unknown');
  for (const [reason, logged] of [
    ['busy', 'busy'],
    ['transaction_failed', 'transaction_failed'],
    ['version_mismatch', undefined],
    ['account_missing', undefined],
    ['invalid_input', undefined],
  ] as const) {
    assert.equal(findFailureCode({ status: 'denied', reason }), logged);
  }
  assert.equal(findFailureCode({ status: 'conflict' }), undefined);
  assert.equal(
    findFailureCode({
      status: 'committed',
      value: { status: 'conflict' },
    }),
    undefined,
  );
});
