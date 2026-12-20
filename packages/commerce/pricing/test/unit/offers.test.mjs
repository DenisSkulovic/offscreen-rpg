import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {
  MEMBERSHIP_OFFER_ID,
  readMembershipOffer,
} = require('@offscreen/pricing');

test('PRC-1 PRC-2 the one monthly offer binds to the configured Price', () => {
  assert.deepEqual(
    readMembershipOffer({ STRIPE_MEMBERSHIP_PRICE_ID: 'price_1Abc' }),
    {
      offerId: MEMBERSHIP_OFFER_ID,
      interval: 'month',
      quantity: 1,
      stripePriceId: 'price_1Abc',
    },
  );
  assert.equal(MEMBERSHIP_OFFER_ID, 'membership-monthly');
});

test('PRC-2 no Price configured is no offer', () => {
  assert.equal(readMembershipOffer({}), null);
  assert.equal(readMembershipOffer({ STRIPE_MEMBERSHIP_PRICE_ID: '' }), null);
});

test('PRC-3 an invalid Price ID throws naming the setting, not the value', () => {
  for (const value of [
    'prod_123',
    'price_',
    'price_a-b',
    `price_${'x'.repeat(251)}`,
  ]) {
    assert.throws(
      () => readMembershipOffer({ STRIPE_MEMBERSHIP_PRICE_ID: value }),
      (error) =>
        error.message.includes('STRIPE_MEMBERSHIP_PRICE_ID') &&
        !error.message.includes(value),
    );
  }
});
