import assert from 'node:assert/strict';
import { test } from 'node:test';
import { idOf } from '../../src/deps.js';
import {
  errorCode,
  isAmbiguous,
  isMissing,
  isReplayable,
  isSavedServerError,
  type Operation,
} from '../../src/operations.js';

const stripeError = (fields: Record<string, unknown>) =>
  Object.assign(new Error('a message with secret details'), {
    type: 'StripeAPIError',
    ...fields,
  });

const NOW = Date.parse('2026-12-22T12:00:00Z');
const operation = (kind: 'customer' | 'checkout', minutes: number) =>
  ({
    id: 'op',
    userId: 'u',
    kind,
    state: 'pending' as const,
    idempotencyKey: 'k',
    request: { customer: {} },
    stripeObjectId: null,
    url: null,
    expiresAt: null,
    errorCode: null,
    createdAt: new Date(NOW - minutes * 60_000),
    updatedAt: new Date(NOW),
  }) satisfies Operation;

test('BIL-4 BIL-8 a Customer create is replayed within 23 hours, a Checkout within 25 minutes', () => {
  assert.equal(isReplayable(operation('customer', 23 * 60 - 1), NOW), true);
  assert.equal(isReplayable(operation('customer', 23 * 60), NOW), false);
  assert.equal(isReplayable(operation('checkout', 24), NOW), true);
  assert.equal(isReplayable(operation('checkout', 25), NOW), false);
});

test('BIL-8 no answer, a server error, 429 and 409 leave the outcome unknown; a refusal does not', () => {
  assert.equal(isAmbiguous(new TypeError('fetch failed')), true);
  for (const statusCode of [undefined, 500, 503, 429, 409]) {
    assert.equal(isAmbiguous(stripeError({ statusCode })), true);
  }
  for (const statusCode of [400, 401, 402, 404]) {
    assert.equal(isAmbiguous(stripeError({ statusCode })), false);
  }
});

test('BIL-4 BIL-8 only a server error Stripe typed itself is saved under the key', () => {
  const answered = stripeError({ rawType: 'api_error', statusCode: 500 });
  assert.equal(isSavedServerError(answered), true);
  assert.equal(isSavedServerError(stripeError({ statusCode: 502 })), false);
  assert.equal(isSavedServerError(new Error('api_error')), false);
});

test('BIL-14 an error is recorded by its code or name, never its message', () => {
  assert.equal(errorCode(stripeError({ code: 'c', rawType: 'r' })), 'c');
  assert.equal(errorCode(stripeError({ rawType: 'r' })), 'r');
  assert.equal(errorCode(stripeError({})), 'StripeAPIError');
  assert.equal(errorCode(new TypeError('secret')), 'TypeError');
  assert.equal(errorCode('secret'), 'unknown_error');
  assert.equal(isMissing(stripeError({ code: 'resource_missing' })), true);
  assert.equal(isMissing(new Error('resource_missing')), false);
});

test('an expandable Stripe field gives its id either way', () => {
  assert.equal(idOf('cus_1'), 'cus_1');
  assert.equal(idOf({ id: 'cus_1' }), 'cus_1');
  assert.equal(idOf(null), null);
  assert.equal(idOf(undefined), null);
});
