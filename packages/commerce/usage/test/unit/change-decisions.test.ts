// Specification: whether an operator's change of a limit or of a freeze is made (USG-4, USG-61,
// USG-67, USG-69), decided from plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freezeRefusal, replayedFreeze } from '../../src/decisions/freeze.js';
import {
  limitChangeRefusal,
  MAX_ACTIVE_LIMITS,
  replayedLimitChange,
  type LimitChange,
} from '../../src/decisions/limits.js';
import { LIMIT_ACCOUNT as ACCOUNT } from '../fixtures/limit-row.js';

const scope = { source: 'llm', provider: 'openrouter', item: 'model-a' };
const change: LimitChange = {
  kind: 'set',
  changeId: 'change',
  mode: 'scripted',
  accountId: ACCOUNT,
  scope,
  window: 'elapsed',
  durationMinutes: 300,
  amountMicrousd: 5_000n,
  expectedVersion: 1,
  operatorId: 'operator',
  reason: 'why',
};
const recorded = {
  limit: {
    mode: 'scripted',
    accountId: ACCOUNT,
    ...scope,
    window: 'elapsed',
    durationMinutes: 300,
  },
  change: {
    kind: 'set',
    amountMicrousd: 5_000n,
    version: 2,
    operatorId: 'operator',
    reason: 'why',
  },
} as const;

test('USG-4 USG-61 a repeated change identity answers with the version it gave', () => {
  assert.equal(replayedLimitChange(undefined, change), undefined);
  assert.deepEqual(replayedLimitChange(recorded, change), {
    status: 'existing',
    version: 2,
  });
  const first = { ...recorded, change: { ...recorded.change, version: 1 } };
  assert.deepEqual(
    replayedLimitChange(first, { ...change, expectedVersion: null }),
    { status: 'existing', version: 1 },
  );
});

test('USG-4 USG-61 a repeated change identity with any other input conflicts', () => {
  for (const other of [
    { kind: 'retire' },
    { mode: 'live' },
    { accountId: null },
    { scope: { ...scope, source: 'image' } },
    { scope: { ...scope, provider: 'fal' } },
    { scope: { ...scope, item: null } },
    { window: 'day' },
    { durationMinutes: 60 },
    { amountMicrousd: 5_001n },
    { expectedVersion: 2 },
    { expectedVersion: null },
    { operatorId: 'another' },
    { reason: 'another' },
  ] as const) {
    assert.deepEqual(
      replayedLimitChange(recorded, { ...change, ...other }),
      { status: 'conflict' },
      Object.keys(other).join(),
    );
  }
});

const RETIRED = '2026-12-22T10:00:00.000Z';
const current = { version: 1, retiredAt: null };
const facts = { payerExists: true, current, activeLimits: 1 };
const creating = { ...change, expectedVersion: null };

test('USG-4 a limit changes only against its current version, or none before it exists', () => {
  assert.equal(limitChangeRefusal(change, facts), undefined);
  const absent = { ...facts, current: undefined };
  assert.equal(limitChangeRefusal(creating, absent), undefined);
  for (const [stale, of] of [
    [creating, facts],
    [{ ...change, expectedVersion: 2 }, facts],
    [change, absent],
  ] as const) {
    assert.equal(limitChangeRefusal(stale, of), 'version_mismatch');
  }
  assert.equal(
    limitChangeRefusal(creating, { ...facts, payerExists: false }),
    'account_missing',
  );
});

test('USG-61 a retired limit is set again by its version and is not retired twice', () => {
  const retired = { ...facts, current: { version: 1, retiredAt: RETIRED } };
  const retire = { ...change, kind: 'retire', amountMicrousd: null } as const;
  assert.equal(limitChangeRefusal(change, retired), undefined);
  assert.equal(limitChangeRefusal(retire, facts), undefined);
  assert.equal(limitChangeRefusal(retire, retired), 'version_mismatch');
});

test('USG-67 one more active limit than 32 is refused; changing or retiring one of them is not', () => {
  assert.equal(MAX_ACTIVE_LIMITS, 32);
  const full = { ...facts, activeLimits: 32 };
  const absent = { ...full, current: undefined };
  const retired = { ...full, current: { version: 1, retiredAt: RETIRED } };
  assert.equal(limitChangeRefusal(creating, absent), 'limit_bound');
  assert.equal(limitChangeRefusal(change, retired), 'limit_bound');
  assert.equal(
    limitChangeRefusal(creating, { ...absent, activeLimits: 31 }),
    undefined,
  );
  assert.equal(limitChangeRefusal(change, full), undefined);
  assert.equal(
    limitChangeRefusal(
      { ...change, kind: 'retire', amountMicrousd: null },
      full,
    ),
    undefined,
  );
});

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
