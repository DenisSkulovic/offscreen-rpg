import assert from 'node:assert/strict';
import { test } from 'node:test';
import { operationFailure } from '../../src/checkout/operation.rules.js';
import {
  errorCode,
  isAmbiguous,
  isMissing,
  isSavedServerError,
} from '../../src/stripe/stripe-error.rules.js';
import { idOf } from '../../src/stripe/stripe-object.rules.js';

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

test('BIL-8 a server error Stripe answered abandons a checkout, whatever its HTTP status', () => {
  for (const statusCode of [undefined, 400, 500]) {
    const answered = stripeError({ rawType: 'api_error', statusCode });
    assert.deepEqual(operationFailure('checkout', answered), {
      state: 'abandoned',
      errorCode: null,
      result: { status: 'retry_later' },
    });
  }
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
