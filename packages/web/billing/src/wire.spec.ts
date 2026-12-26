import { describe, expect, it } from 'vitest';
import { redirectSchema } from './wire';

const accepts = (answer: unknown) => redirectSchema.safeParse(answer).success;

describe('redirectSchema', () => {
  it('BLW-18 the browser is only ever sent to an https address', () => {
    expect(
      accepts({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' }),
    ).toBe(true);
    expect(accepts({ url: 'http://checkout.stripe.com/c/pay/cs_test_1' })).toBe(
      false,
    );
    expect(accepts({ url: 'javascript:alert(1)' })).toBe(false);
    expect(accepts({ url: '/account/billing' })).toBe(false);
    expect(accepts({})).toBe(false);
  });
});
