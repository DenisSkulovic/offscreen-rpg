import { expect, test } from 'vitest';
import { makeStripeError } from '../../test/fixtures/fake-stripe.js';
import { operationFailure, pendingOperation } from './operation.rules.js';

const RETRY_LATER = { kind: 'retry_later' };

test('BIL-45 BIL-55 BIL-129 a new operation is pending, with a key fixed by its id', () => {
  const createdAt = new Date('2026-12-22T12:00:00Z');
  const request = { customer: { metadata: { storyhand_user_id: 'user_1' } } };
  const input = { id: 'op_1', userId: 'user_1', createdAt, request };

  const operation = pendingOperation({ ...input, kind: 'customer' });

  expect(operation).toStrictEqual({
    ...input,
    kind: 'customer',
    state: 'pending',
    idempotencyKey: 'storyhand-billing-op_1',
    updatedAt: createdAt,
  });
});

test.each([
  { statusCode: undefined },
  { statusCode: 400 },
  { statusCode: 500 },
])(
  'BIL-62 an api_error with the status $statusCode abandons a checkout',
  ({ statusCode }) => {
    const error = makeStripeError({ rawType: 'api_error', statusCode });

    expect(operationFailure('checkout', error)).toStrictEqual({
      state: 'abandoned',
      errorCode: null,
      result: RETRY_LATER,
    });
  },
);

test('BIL-8 BIL-46 an api_error keeps a Customer create pending, and is noted on it', () => {
  const error = makeStripeError({ rawType: 'api_error', statusCode: 500 });

  expect(operationFailure('customer', error)).toStrictEqual({
    state: 'pending',
    errorCode: 'api_error',
    result: RETRY_LATER,
  });
});

test.each([
  { kind: 'customer', error: new TypeError('fetch failed') },
  { kind: 'checkout', error: new TypeError('fetch failed') },
  { kind: 'customer', error: makeStripeError({ statusCode: 503 }) },
  { kind: 'checkout', error: makeStripeError({ statusCode: 503 }) },
] as const)(
  'BIL-8 a $kind create whose outcome is unknown after "$error.message" stays pending',
  ({ kind, error }) => {
    expect(operationFailure(kind, error)).toStrictEqual({
      state: 'pending',
      errorCode: null,
      result: RETRY_LATER,
    });
  },
);

test.each([{ kind: 'customer' }, { kind: 'checkout' }] as const)(
  "BIL-66 BIL-67 any other error fails a $kind create with Stripe's code",
  ({ kind }) => {
    const code = 'parameter_missing';
    const error = makeStripeError({ statusCode: 400, code });

    expect(operationFailure(kind, error)).toStrictEqual({
      state: 'failed',
      errorCode: code,
      result: { kind: 'failed', code },
    });
  },
);
