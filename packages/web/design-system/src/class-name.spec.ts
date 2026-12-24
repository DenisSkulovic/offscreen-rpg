import { describe, expect, it } from 'vitest';
import { mergeClassName } from './class-name';

describe('mergeClassName', () => {
  it('DS-34 adds the family classes to a string className', () => {
    expect(mergeClassName('p-2 text-sm', 'p-4')).toBe('text-sm p-4');
  });

  it('DS-34 keeps a function className a function of the state', () => {
    const merged = mergeClassName('flex', (state: { open: boolean }) =>
      state.open ? 'open' : 'closed',
    );
    expect(typeof merged === 'function' && merged({ open: true })).toBe(
      'flex open',
    );
  });
});
