import * as pricing from '@offscreen/pricing';
import { expect, test } from 'vitest';

test('PRC-4 PRC-8 the package exports exactly the offer ID and the function that finds the offer', () => {
  expect(Object.keys(pricing).sort()).toStrictEqual([
    'MEMBERSHIP_OFFER_ID',
    'findMembershipOffer',
  ]);
});
