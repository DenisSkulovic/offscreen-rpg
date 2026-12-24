import assert from 'node:assert/strict';
import { test } from 'vitest';

import { MEMBERSHIP_OFFER_ID, readMembershipOffer } from './offer.rules.js';

function read(value: string) {
  return readMembershipOffer({ STRIPE_MEMBERSHIP_PRICE_ID: value });
}

test('PRC-1 PRC-2 the one monthly offer binds to the configured Price', () => {
  assert.deepEqual(read('price_1Abc'), {
    offerId: MEMBERSHIP_OFFER_ID,
    interval: 'month',
    quantity: 1,
    stripePriceId: 'price_1Abc',
  });
  assert.equal(MEMBERSHIP_OFFER_ID, 'membership-monthly');
});

test('PRC-2 no Price configured is no offer', () => {
  assert.equal(readMembershipOffer({}), null);
  assert.equal(read(''), null);
});

test('PRC-3 a Price ID of 1 to 250 letters, digits or underscores is accepted', () => {
  for (const value of ['price_a', 'price_A_9', `price_${'x'.repeat(250)}`]) {
    assert.equal(read(value)?.stripePriceId, value);
  }
});

test('PRC-3 an invalid Price ID throws naming the setting, not the value', () => {
  for (const value of [
    'prod_123',
    'price_',
    'price_a-b',
    `price_${'x'.repeat(251)}`,
    'xprice_a',
    'price_a ',
  ]) {
    assert.throws(
      () => read(value),
      (error: unknown) =>
        error instanceof Error &&
        error.message.includes('STRIPE_MEMBERSHIP_PRICE_ID') &&
        !error.message.includes(value),
    );
  }
});
