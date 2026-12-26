import { describe, expect, it } from 'vitest';
import { readBillingAddress } from './address';

describe('readBillingAddress', () => {
  it.each([
    [{ checkout: 'returned' }, true],
    [{}, false],
    [{ checkout: 'cancelled' }, false],
    [{ checkout: ['returned', 'returned'] }, false],
  ])('BLW-32 BLW-33 %j means returned: %s', (query, returned) => {
    expect(readBillingAddress(query)).toEqual({ returned });
  });
});
