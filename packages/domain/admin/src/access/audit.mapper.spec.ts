import assert from 'node:assert/strict';
import { test } from 'vitest';
import { COMMAND_ID, enter, grant, ID } from '../../test/fixtures/operator.js';
import {
  toChangeEntry,
  toDenialEntry,
  toDisclosureEntry,
  toListedEntries,
  toSummaryListEntries,
} from './audit.mapper.js';

/* Each row is written out whole: a name, amount or reason in it would fail the case. */
const read = grant('account.usage.read', null);
const row = {
  actorUserId: 'staff',
  designationId: ID,
  correlationId: COMMAND_ID,
};

test('AD-24 a disclosure names the actor, action, designation and subject', () => {
  assert.deepEqual(
    toDisclosureEntry(read, 'account.usage.read', 'player', COMMAND_ID),
    {
      ...row,
      action: 'account.usage.read',
      outcome: 'disclosure-authorized',
      coverage: 'subject',
      subjectUserId: 'player',
    },
  );
});

test('AD-22 AD-24 a Usage list is one row per account, or one empty-list row', () => {
  assert.deepEqual(
    toListedEntries(read, ['player', 'other'], COMMAND_ID).map((entry) => [
      entry.action,
      entry.coverage,
      entry.subjectUserId,
    ]),
    [
      ['account.usage.read', 'subject', 'player'],
      ['account.usage.read', 'subject', 'other'],
    ],
  );
  assert.deepEqual(toListedEntries(read, [], COMMAND_ID), [
    {
      ...row,
      action: 'account.usage.read',
      outcome: 'disclosure-authorized',
      coverage: 'empty-list',
      subjectUserId: null,
    },
  ]);
});

test('AD-24 the granted list records each account under its own grant', () => {
  const own = grant('account.summary.read', 'player', {
    designationId: COMMAND_ID,
  });
  const entries = toSummaryListEntries(
    enter,
    new Map([['player', own]]),
    ['player'],
    COMMAND_ID,
  );
  assert.deepEqual(entries, [
    {
      ...row,
      designationId: COMMAND_ID,
      action: 'account.summary.read',
      outcome: 'disclosure-authorized',
      coverage: 'subject',
      subjectUserId: 'player',
    },
  ]);
});

test('AD-22 an empty granted list is one row under the shell’s grant', () => {
  assert.deepEqual(toSummaryListEntries(enter, new Map(), [], COMMAND_ID), [
    {
      ...row,
      action: 'account.summary.read',
      outcome: 'disclosure-authorized',
      coverage: 'empty-list',
      subjectUserId: null,
    },
  ]);
});

test('AD-8 a user AuthN returns without being asked for has no row and fails', () => {
  assert.throws(
    () => toSummaryListEntries(enter, new Map(), ['stranger'], COMMAND_ID),
    /not asked for/,
  );
});

test('AD-23 a denial names the operator, the action and the outcome', () => {
  assert.deepEqual(toDenialEntry(enter, 'account.allowance.set', COMMAND_ID), {
    ...row,
    action: 'account.allowance.set',
    outcome: 'denied',
    coverage: 'denial',
    subjectUserId: null,
  });
});

test('AD-24 AD-25 a change attempt carries its command ID, and the platform’s no subject', () => {
  const change = {
    action: 'account.allowance.set' as const,
    targetUserId: 'player',
    commandId: COMMAND_ID,
  };
  const allowed = {
    ...row,
    action: 'account.allowance.set',
    outcome: 'mutation-authorized',
  };
  assert.deepEqual(toChangeEntry(read, change), {
    ...allowed,
    coverage: 'subject',
    subjectUserId: 'player',
  });
  assert.deepEqual(toChangeEntry(read, { ...change, targetUserId: null }), {
    ...allowed,
    coverage: 'platform',
    subjectUserId: null,
  });
});
