import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  errorCode,
  isAmbiguous,
  isMissing,
  isSavedServerError,
  stripeFailure,
  toFailure,
} from './stripe-error.rules.js';

const stripeError = (fields: Record<string, unknown>) =>
  Object.assign(new Error('a message with secret details'), {
    type: 'StripeAPIError',
    ...fields,
  });

test('BIL-8 no answer, a server error, 429 and 409 leave the outcome unknown; a refusal does not', () => {
  assert.equal(isAmbiguous(new TypeError('fetch failed')), true);
  for (const statusCode of [undefined, 500, 503, 429, 409]) {
    assert.equal(isAmbiguous(stripeError({ statusCode })), true);
  }
  for (const statusCode of [400, 401, 402, 404, 499]) {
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

test('BIL-8 only an error of the SDK is read as a Stripe failure', () => {
  const other = Object.assign(new Error('x'), {
    type: 'OtherError',
    code: 'resource_missing',
  });
  assert.equal(stripeFailure(other), null);
  assert.equal(stripeFailure({ type: 'StripeAPIError' }), null);
  assert.equal(isMissing(other), false);
});

test('BIL-8 BIL-10 a failed call that stored nothing is retry_later when unknown, failed with its code when refused', () => {
  assert.deepEqual(toFailure(stripeError({ statusCode: 500 })), {
    status: 'retry_later',
  });
  assert.deepEqual(
    toFailure(stripeError({ statusCode: 402, code: 'card_declined' })),
    { status: 'failed', code: 'card_declined' },
  );
});
