import { describe, expect, it } from 'vitest';
import { formatUsd, usdToMicrousd } from '../src/money';

describe('usdToMicrousd', () => {
  it.each([
    ['0', '0'],
    ['12.5', '12500000'],
    ['0.000001', '1'],
    ['0.1', '100000'],
    // Above the largest integer a Number holds exactly.
    ['9223372036854.775807', '9223372036854775807'],
  ])('ADW-13 converts %s exactly', (usd, microusd) => {
    expect(usdToMicrousd(usd)).toBe(microusd);
  });

  it.each(['', '-1', '+1', '1e3', '1,5', '.5', '5.', '0.0000001', 'NaN'])(
    'ADW-13 refuses %j',
    (usd) => {
      expect(usdToMicrousd(usd)).toBeNull();
    },
  );
});

describe('formatUsd', () => {
  it.each([
    ['0', '$0.00'],
    ['1500000', '$1.50'],
    ['-1', '-$0.000001'],
    ['123456789012345678901234', '$123456789012345678.901234'],
  ])('ADW-7 shows %s without rounding', (microusd, shown) => {
    expect(formatUsd(microusd)).toBe(shown);
  });
});
