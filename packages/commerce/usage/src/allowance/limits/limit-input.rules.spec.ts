import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasValidDuration } from './limit-input.rules.js';

test('USG-67 an elapsed window of an account has 60 to 527,040 minutes, no other window any', () => {
  const valid = (
    window: string,
    accountId: string | null,
    durationMinutes: number | null,
  ) => hasValidDuration({ window, accountId, durationMinutes });
  assert.equal(valid('elapsed', 'account', 60), true);
  assert.equal(valid('elapsed', 'account', 527_040), true);
  assert.equal(valid('elapsed', 'account', 59), false);
  assert.equal(valid('elapsed', 'account', 527_041), false);
  assert.equal(valid('elapsed', 'account', null), false);
  assert.equal(valid('elapsed', null, 60), false);
  assert.equal(valid('day', null, null), true);
  assert.equal(valid('day', 'account', 60), false);
});
