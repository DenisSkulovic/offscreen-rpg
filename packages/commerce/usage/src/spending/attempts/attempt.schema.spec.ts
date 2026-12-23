// The input bounds of the calls about one attempt (USG-21, USG-46, USG-56, USG-57). Pure parsing:
// no database.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  attemptClearanceInput,
  releaseInput,
  reserveInput,
} from './attempt.schema.js';

const attemptId = '00000000-0000-4000-8000-000000000001';

const accountId = '00000000-0000-4000-8000-000000000001';

test('USG-57 a reservation may name only the expected existing attempt', () => {
  const reserve = (extra: Record<string, unknown>) =>
    reserveInput.safeParse({
      operationId: attemptId,
      execution: 'exec-1',
      attemptKey: 'call-1',
      source: 'llm',
      provider: 'openrouter',
      item: 'model-a',
      amountMicrousd: 1n,
      ...extra,
    }).success;
  assert.equal(reserve({}), true);
  assert.equal(reserve({ expect: 'existing' }), true);
  assert.equal(reserve({ expect: 'new' }), false);
});

test('USG-56 a clearance read names the operation, the attempt key and the binding', () => {
  const read = (extra: Record<string, unknown>) =>
    attemptClearanceInput.safeParse({
      operationId: attemptId,
      attemptKey: 'call-1',
      binding: 'exec-1',
      ...extra,
    }).success;
  assert.equal(read({}), true);
  assert.equal(read({ binding: '' }), false);
  assert.equal(read({ attemptKey: undefined }), false);
  assert.equal(read({ extra: 1 }), false);
});

test('USG-21 a release may carry only the proof that nothing was sent', () => {
  const release = (extra: Record<string, unknown>) =>
    releaseInput.safeParse({ attemptId, execution: 'exec-1', ...extra })
      .success;
  assert.equal(release({}), true);
  assert.equal(release({ notSent: true }), true);
  assert.equal(release({ notSent: false }), false);
  assert.equal(release({ notSent: 'yes' }), false);
  assert.equal(release({ other: true }), false);
});

test('USG-46 a call’s route parts are at most 256 bytes and its amount fits Usage’s range', () => {
  const reserves = (over: Record<string, unknown>) =>
    reserveInput.safeParse({
      operationId: accountId,
      execution: 'exec-1',
      attemptKey: 'k',
      source: 'llm',
      provider: 'openrouter',
      item: 'm',
      amountMicrousd: 0n,
      ...over,
    }).success;
  assert.equal(reserves({}), true);
  for (const part of ['source', 'provider', 'item', 'attemptKey']) {
    assert.equal(reserves({ [part]: 'x'.repeat(256) }), true, part);
    assert.equal(reserves({ [part]: 'x'.repeat(257) }), false, part);
  }
  assert.equal(reserves({ amountMicrousd: 2n ** 63n - 1n }), true);
  assert.equal(reserves({ amountMicrousd: 2n ** 63n }), false);
  assert.equal(reserves({ amountMicrousd: -1n }), false);
});
