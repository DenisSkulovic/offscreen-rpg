import { expect, test } from 'vitest';
import { makeStripeError } from '../../test/fixtures/fake-stripe.js';
import { operationFailure, pendingOperation } from './operation.rules.js';

const RETRY_LATER = { kind: 'retry_later' };

test('BIL-55 BIL-129 a new operation is pending, with a key fixed by its id', () => {
  const createdAt = new Date('2026-12-22T12:00:00Z');
  const request = { checkout: { mode: 'subscription' as const } };
  const input = { id: 'op_1', userId: 'user_1', createdAt, request };

  const operation = pendingOperation({ ...input, kind: 'checkout' });

  expect(operation).toStrictEqual({
    ...input,
    kind: 'checkout',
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

    expect(operationFailure(error)).toStrictEqual({
      state: 'abandoned',
      errorCode: null,
      result: RETRY_LATER,
    });
  },
);

test.each([
  { error: new TypeError('fetch failed') },
  { error: makeStripeError({ statusCode: 503 }) },
])(
  'BIL-8 a create whose outcome is unknown after "$error.message" stays pending',
  ({ error }) => {
    expect(operationFailure(error)).toStrictEqual({
      state: 'pending',
      errorCode: null,
      result: RETRY_LATER,
    });
  },
);

test("BIL-66 BIL-67 any other error fails the create with Stripe's code", () => {
  const code = 'parameter_missing';
  const error = makeStripeError({ statusCode: 400, code });

  expect(operationFailure(error)).toStrictEqual({
    state: 'failed',
    errorCode: code,
    result: { kind: 'failed', code },
  });
});
