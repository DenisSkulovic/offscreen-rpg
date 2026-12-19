import { describe, expect, it } from 'vitest';
import { formatMicrousd, maximumText } from '../src/components/money';

describe('amounts', () => {
  it('STW-15 shows exact amounts, never rounded', () => {
    expect(formatMicrousd('0')).toBe('$0.00');
    expect(formatMicrousd('1500000')).toBe('$1.50');
    expect(formatMicrousd('1234567')).toBe('$1.234567');
    expect(formatMicrousd('1')).toBe('$0.000001');
  });

  it('STW-34 says a scripted maximum is simulated', () => {
    expect(maximumText('1500000', true)).toContain('simulated');
    expect(maximumText('1500000', false)).toContain('sponsored allowance');
  });
});
