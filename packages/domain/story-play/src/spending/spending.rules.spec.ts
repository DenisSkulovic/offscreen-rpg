// Specification: Usage's reasons in a participant's words (SP-36).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { spendingRefusal } from './spending.rules.js';

it('SP-36 the account limit, the platform limit, a missing payer and a freeze are refusals, and every other reason is none', () => {
  assert.deepEqual(
    [
      'account_limit_exceeded',
      'platform_limit_exceeded',
      'payer_missing',
      'frozen',
      'not_authorized',
      'invalid_input',
      'busy',
    ].map((reason) => spendingRefusal(reason)?.refused),
    [
      'allowance_used_up',
      'writing_unavailable',
      'writing_unavailable',
      'writing_paused',
      undefined,
      undefined,
      undefined,
    ],
  );
});
