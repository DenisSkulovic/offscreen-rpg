import { expect, test } from 'vitest';
import { findAccountRefusal } from './account-refusal.rules.js';

function bodyOf(source: string): string {
  return JSON.stringify({
    error: { code: 402, metadata: { limit_source: source } },
  });
}

test.each([
  { status: 401, body: undefined, reason: 'key_rejected' },
  { status: 402, body: undefined, reason: 'credit_short' },
  { status: 402, body: 'no JSON', reason: 'credit_short' },
  { status: 402, body: '{"error":null}', reason: 'credit_short' },
  { status: 402, body: bodyOf('openrouter_credits'), reason: 'credit_short' },
  { status: 402, body: bodyOf('openrouter_key_limit'), reason: 'credit_short' },
  {
    status: 402,
    body: bodyOf('openrouter_in_flight_budget'),
    reason: 'in_flight_budget',
  },
  { status: 403, body: bodyOf('openrouter_credits'), reason: undefined },
  { status: 429, body: undefined, reason: undefined },
  { status: undefined, body: undefined, reason: undefined },
])(
  'MOD-188 an HTTP $status with the body $body refuses the account for $reason',
  ({ status, body, reason }) => {
    expect(findAccountRefusal(status, body)).toBe(reason);
  },
);
