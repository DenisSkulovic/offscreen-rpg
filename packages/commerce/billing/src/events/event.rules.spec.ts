import { expect, test } from 'vitest';
import { afterEventError, eventObject, findObjectId } from './event.rules.js';

const FAILURE = new TypeError('a message with secret details');

test.each([
  { type: 'checkout.session.completed', kind: 'session' },
  { type: 'checkout.session.expired', kind: 'session' },
  { type: 'customer.subscription.created', kind: 'subscription' },
  { type: 'customer.subscription.updated', kind: 'subscription' },
  { type: 'customer.subscription.deleted', kind: 'subscription' },
  { type: 'customer.subscription.paused', kind: 'subscription' },
  { type: 'invoice.paid', kind: 'invoice' },
  { type: 'invoice.payment_failed', kind: 'invoice' },
  { type: 'invoice.voided', kind: 'invoice' },
])('BIL-15 an event of type $type is applied', ({ type, kind }) => {
  const object = eventObject({ type, objectId: 'x_1' });

  expect(object).toStrictEqual({ kind, id: 'x_1' });
});

test.each([
  { type: 'checkout.session.async_payment_failed' },
  { type: 'checkout.session.async_payment_succeeded' },
  { type: 'customer.created' },
  { type: 'customer.updated' },
  { type: 'invoiceitem.created' },
  { type: 'payment_intent.succeeded' },
  { type: 'charge.refunded' },
])('BIL-15 BIL-90 an event of type $type is not applied', ({ type }) => {
  const object = eventObject({ type, objectId: 'x_1' });

  expect(object).toBeUndefined();
});

test('BIL-139 an event of an applied type without an object id is not applied', () => {
  const object = eventObject({ type: 'invoice.paid', objectId: null });

  expect(object).toBeUndefined();
});

test('BIL-79 an event is about the object whose id it names', () => {
  const id = findObjectId({ id: 'sub_1', object: 'subscription' });

  expect(id).toBe('sub_1');
});

test.each([
  { object: null },
  { object: undefined },
  { object: 'sub_1' },
  { object: {} },
  { object: { id: 7 } },
])('BIL-139 the object $object has no id', ({ object }) => {
  const id = findObjectId(object);

  expect(id).toBeUndefined();
});

test.each([{ attempts: 1 }, { attempts: 9 }])(
  'BIL-86 an error on attempt $attempts leaves the event for another',
  ({ attempts }) => {
    const decision = afterEventError(attempts, FAILURE);

    expect(decision).toStrictEqual({ kind: 'retry', code: 'TypeError' });
  },
);

test.each([{ attempts: 10 }, { attempts: 11 }])(
  'BIL-88 BIL-133 an error on attempt $attempts is the last',
  ({ attempts }) => {
    const decision = afterEventError(attempts, FAILURE);

    expect(decision).toStrictEqual({ kind: 'failed', code: 'TypeError' });
  },
);

test.each([{ attempts: 1 }, { attempts: 10 }])(
  'BIL-84 an object missing at Stripe on attempt $attempts is gone, not a failure',
  ({ attempts }) => {
    const missing = Object.assign(new Error('gone'), {
      type: 'StripeInvalidRequestError',
      code: 'resource_missing',
    });

    const decision = afterEventError(attempts, missing);

    expect(decision).toStrictEqual({ kind: 'gone' });
  },
);
