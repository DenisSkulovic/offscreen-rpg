import { expect, test } from 'vitest';

import { findMembershipOffer } from './offer.rules.js';

test('PRC-1 PRC-2 PRC-5 the one monthly offer is bound to the configured Price and holds no amount', () => {
  const offer = findMembershipOffer({
    STRIPE_MEMBERSHIP_PRICE_ID: 'price_1Abc',
  });

  expect(offer).toStrictEqual({
    offerId: 'membership-monthly',
    interval: 'month',
    quantity: 1,
    stripePriceId: 'price_1Abc',
  });
});

test.each([
  { given: 'an absent setting', env: {} },
  { given: 'an empty setting', env: { STRIPE_MEMBERSHIP_PRICE_ID: '' } },
])('PRC-6 $given is no offer', ({ env }) => {
  expect(findMembershipOffer(env)).toBeUndefined();
});

test.each([
  { given: 'one letter', id: 'price_a' },
  { given: 'letters, digits and underscores', id: 'price_A_9' },
  { given: '250 characters', id: `price_${'x'.repeat(250)}` },
])('PRC-2 PRC-3 a Price ID with $given is accepted', ({ id }) => {
  const offer = findMembershipOffer({ STRIPE_MEMBERSHIP_PRICE_ID: id });

  expect(offer?.stripePriceId).toBe(id);
});

test.each([
  { given: 'another prefix', value: 'prod_123' },
  { given: 'nothing after the prefix', value: 'price_' },
  { given: 'a hyphen', value: 'price_a-b' },
  { given: '251 characters', value: `price_${'x'.repeat(251)}` },
  { given: 'text before the prefix', value: 'xprice_a' },
  { given: 'a space at the end', value: 'price_a ' },
])(
  'PRC-3 PRC-7 a setting with $given throws, naming the setting and not its value',
  ({ value }) => {
    const find = () =>
      findMembershipOffer({ STRIPE_MEMBERSHIP_PRICE_ID: value });

    expect(find).toThrow('STRIPE_MEMBERSHIP_PRICE_ID is not a Stripe Price ID');
    expect(find).not.toThrow(value);
  },
);
