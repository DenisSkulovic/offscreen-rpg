import assert from 'node:assert/strict';
import { test } from 'node:test';
import { operationFailure, pendingOperation } from './operation.rules.js';

const stripeError = (fields: Record<string, unknown>) =>
  Object.assign(new Error('a message with secret details'), {
    type: 'StripeAPIError',
    ...fields,
  });

test('BIL-32 a new operation is pending, with a key fixed by its id', () => {
  const createdAt = new Date('2026-12-22T12:00:00Z');
  const input = {
    id: 'op_1',
    userId: 'user_1',
    kind: 'customer',
    createdAt,
    request: { customer: { metadata: { storyhand_user_id: 'user_1' } } },
  } as const;
  assert.deepEqual(pendingOperation(input), {
    ...input,
    state: 'pending',
    idempotencyKey: 'storyhand-billing-op_1',
    updatedAt: createdAt,
  });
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

test('BIL-4 BIL-8 an unknown outcome stays pending, and a Customer keeps that Stripe saved a server error', () => {
  const answered = stripeError({ rawType: 'api_error', statusCode: 500 });
  assert.deepEqual(operationFailure('customer', answered), {
    state: null,
    errorCode: 'api_error',
    result: { status: 'retry_later' },
  });
  for (const kind of ['customer', 'checkout'] as const) {
    assert.deepEqual(operationFailure(kind, new TypeError('fetch failed')), {
      state: null,
      errorCode: null,
      result: { status: 'retry_later' },
    });
  }
});

test("BIL-8 any other Stripe error fails the operation with Stripe's code", () => {
  const refused = stripeError({ statusCode: 400, code: 'parameter_missing' });
  for (const kind of ['customer', 'checkout'] as const) {
    assert.deepEqual(operationFailure(kind, refused), {
      state: 'failed',
      errorCode: 'parameter_missing',
      result: { status: 'failed', code: 'parameter_missing' },
    });
  }
});
