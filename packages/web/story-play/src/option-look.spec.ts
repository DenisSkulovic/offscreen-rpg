import { describe, expect, it } from 'vitest';
import { optionLook } from './option-look';

describe('optionLook', () => {
  it('SPW-112 SPW-113 gives the tone and the glow, and the symbol as a sign', () => {
    expect(
      optionLook({ tone: 'amber', glow: true, symbol: 'trade' }),
    ).toStrictEqual({ tone: 'amber', glow: true, sign: 'trade' });
    expect(
      optionLook({ tone: 'blue', glow: false, symbol: 'none' }),
    ).toStrictEqual({ tone: 'blue', glow: false, sign: undefined });
  });

  it('SPW-114 gives nothing for no style, or one that shows nothing', () => {
    expect(optionLook(undefined)).toBeUndefined();
    expect(
      optionLook({ tone: 'plain', glow: false, symbol: 'none' }),
    ).toBeUndefined();
  });
});
