import { expect, test } from 'vitest';
import { makeStripeError } from '../../test/fixtures/fake-stripe.js';
import {
  errorCode,
  isAmbiguous,
  isMissing,
  isSavedServerError,
  stripeFailure,
  toFailure,
} from './stripe-error.rules.js';

const NOT_STRIPE = Object.assign(new Error('x'), {
  type: 'OtherError',
  code: 'resource_missing',
});

test.each([
  { statusCode: undefined, unknown: true },
  { statusCode: 500, unknown: true },
  { statusCode: 503, unknown: true },
  { statusCode: 429, unknown: true },
  { statusCode: 409, unknown: true },
  { statusCode: 400, unknown: false },
  { statusCode: 401, unknown: false },
  { statusCode: 402, unknown: false },
  { statusCode: 404, unknown: false },
  { statusCode: 499, unknown: false },
])(
  'BIL-61 the outcome is unknown after the status $statusCode: $unknown',
  ({ statusCode, unknown }) => {
    expect(isAmbiguous(makeStripeError({ statusCode }))).toBe(unknown);
  },
);

test('BIL-61 the outcome is unknown after an error that is not of Stripe', () => {
  expect(isAmbiguous(new TypeError('fetch failed'))).toBe(true);
});

test.each([
  {
    error: makeStripeError({ rawType: 'api_error', statusCode: 500 }),
    saved: true,
  },
  { error: makeStripeError({ statusCode: 502 }), saved: false },
  { error: new Error('api_error'), saved: false },
])(
  'BIL-62 BIL-181 only a server error that Stripe typed itself is saved under the key: $saved',
  ({ error, saved }) => {
    expect(isSavedServerError(error)).toBe(saved);
  },
);

test.each([
  { error: makeStripeError({ code: 'c', rawType: 'r' }), code: 'c' },
  { error: makeStripeError({ rawType: 'r' }), code: 'r' },
  { error: makeStripeError({}), code: 'StripeAPIError' },
  { error: new TypeError('secret'), code: 'TypeError' },
  { error: 'secret', code: 'unknown_error' },
])(
  'BIL-87 an error is recorded as $code, never by its message',
  ({ error, code }) => {
    expect(errorCode(error)).toBe(code);
  },
);

test.each([
  { error: makeStripeError({ code: 'resource_missing' }), missing: true },
  { error: makeStripeError({ code: 'parameter_missing' }), missing: false },
  { error: new Error('resource_missing'), missing: false },
  { error: NOT_STRIPE, missing: false },
])(
  'BIL-84 BIL-138 an object is gone only when Stripe says resource_missing: $missing',
  ({ error, missing }) => {
    expect(isMissing(error)).toBe(missing);
  },
);

test.each([{ error: NOT_STRIPE }, { error: { type: 'StripeAPIError' } }])(
  'BIL-61 $error is not an answer of Stripe',
  ({ error }) => {
    expect(stripeFailure(error)).toBeUndefined();
  },
);

test.each([
  { statusCode: 500, failure: { kind: 'retry_later' } },
  { statusCode: 402, failure: { kind: 'failed', code: 'card_declined' } },
])(
  'BIL-60 BIL-67 BIL-74 BIL-75 a call that ends with the status $statusCode is $failure.kind',
  ({ statusCode, failure }) => {
    const error = makeStripeError({ statusCode, code: 'card_declined' });

    expect(toFailure(error)).toStrictEqual(failure);
  },
);
