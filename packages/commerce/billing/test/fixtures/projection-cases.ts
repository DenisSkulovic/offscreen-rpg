// The Stripe that the cases of the projection read from.
import { CUSTOMER, PRICE } from './facts.js';
import { FakeStripe } from './fake-stripe.js';

/** The first subscription a fresh fake holds and its invoice; `changes` replace its defaults. */
export function makeStripe(
  changes: Partial<Parameters<FakeStripe['subscription']>[0]> = {},
): FakeStripe {
  const fake = new FakeStripe();
  fake.subscription({
    customer: CUSTOMER,
    priceId: PRICE,
    status: 'active',
    ...changes,
  });
  return fake;
}

/** A subscription bought at the Price the offer sold before, of the same product. */
export function makeEarlierStripe(): FakeStripe {
  const fake = new FakeStripe();
  fake.prices.set('price_earlier', fake.productOf(PRICE));
  fake.subscription({
    customer: CUSTOMER,
    priceId: 'price_earlier',
    status: 'active',
  });
  return fake;
}
