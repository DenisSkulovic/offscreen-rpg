import { describe, expect, it } from 'vitest';
import { formatMicrousd } from '../src/components/money';

describe('amounts', () => {
  it.each([
    ['0', '$0.00'],
    ['30', '$0.00003'],
    ['1000000', '$1.00'],
    ['1234567', '$1.234567'],
    ['9223372036854775807', '$9223372036854.775807'],
  ])('STW-15 shows %s micro-USD exactly as %s', (microusd, shown) => {
    expect(formatMicrousd(microusd)).toBe(shown);
  });
});
