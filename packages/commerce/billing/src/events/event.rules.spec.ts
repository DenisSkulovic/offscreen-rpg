import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterEventError, eventObject, readObjectId } from './event.rules.js';

test('BIL-15 only finished Checkout Sessions, subscriptions and invoices are read again', () => {
  for (const [type, kind] of [
    ['checkout.session.completed', 'session'],
    ['checkout.session.expired', 'session'],
    ['customer.subscription.created', 'subscription'],
    ['customer.subscription.updated', 'subscription'],
    ['customer.subscription.deleted', 'subscription'],
    ['customer.subscription.paused', 'subscription'],
    ['invoice.paid', 'invoice'],
    ['invoice.payment_failed', 'invoice'],
    ['invoice.voided', 'invoice'],
    ['checkout.session.async_payment_failed', undefined],
    ['checkout.session.async_payment_succeeded', undefined],
    ['customer.created', undefined],
    ['customer.updated', undefined],
    ['invoiceitem.created', undefined],
    ['payment_intent.succeeded', undefined],
    ['charge.refunded', undefined],
  ] as const) {
    const object = eventObject({ type, objectId: 'x_1' });
    assert.equal(object?.kind, kind, type);
    assert.equal(object?.id, kind && 'x_1', type);
  }
  assert.equal(eventObject({ type: 'invoice.paid', objectId: null }), null);
});

test("BIL-13 an event's object is named only by a string id", () => {
  assert.equal(readObjectId({ id: 'sub_1', object: 'subscription' }), 'sub_1');
  for (const object of [null, undefined, 'sub_1', {}, { id: 7 }]) {
    assert.equal(readObjectId(object), null, JSON.stringify(object));
  }
});

test('BIL-14 BIL-35 an error leaves it for a retry until the tenth attempt; a missing object ends it', () => {
  const error = new TypeError('a message with secret details');
  assert.deepEqual(afterEventError(9, error), {
    status: 'retry',
    code: 'TypeError',
  });
  assert.deepEqual(afterEventError(10, error), {
    status: 'failed',
    code: 'TypeError',
  });
  const missing = Object.assign(new Error('gone'), {
    type: 'StripeInvalidRequestError',
    code: 'resource_missing',
  });
  assert.deepEqual(afterEventError(10, missing), { status: 'gone' });
});
