// The input bounds of limits (USG-67). Pure parsing: no database.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retireLimitInput, setLimitInput } from './limit.schema.js';

const accountId = '00000000-0000-4000-8000-000000000001';
const changeId = '00000000-0000-4000-8000-000000000002';

const limit = (extra: Record<string, unknown>) => ({
  changeId,
  mode: 'scripted',
  accountId,
  window: 'elapsed',
  durationMinutes: 60,
  amountMicrousd: 1_000_000n,
  expectedVersion: null,
  operatorId: 'operator',
  reason: 'test',
  ...extra,
});

const sets = (extra: Record<string, unknown>) =>
  setLimitInput.safeParse(limit(extra)).success;

const retires = (extra: Record<string, unknown>) => {
  const { amountMicrousd: _amount, ...named } = limit(extra);
  return retireLimitInput.safeParse({ ...named, expectedVersion: 1 }).success;
};

test('USG-67 an account elapsed window lasts 60 to 527,040 whole minutes', () => {
  assert.equal(sets({ durationMinutes: 60 }), true);
  assert.equal(sets({ durationMinutes: 527_040 }), true);
  assert.equal(sets({ durationMinutes: 59 }), false);
  assert.equal(sets({ durationMinutes: 527_041 }), false);
  assert.equal(sets({ durationMinutes: null }), false);
  assert.equal(retires({ durationMinutes: 59 }), false);
  assert.equal(retires({ durationMinutes: 300 }), true);
});

test('USG-67 only an account has an elapsed window, and no other window has a duration', () => {
  assert.equal(sets({ accountId: null }), false);
  assert.equal(sets({ window: 'day', durationMinutes: null }), true);
  assert.equal(sets({ window: 'day', durationMinutes: 60 }), false);
  assert.equal(
    sets({ window: 'lifetime', accountId: null, durationMinutes: null }),
    true,
  );
});
