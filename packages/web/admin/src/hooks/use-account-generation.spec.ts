import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useAccountGeneration } from './use-account-generation';

describe('useAccountGeneration', () => {
  it('ADW-22 ADW-59 counts another account, or none where there was one, and not a first one', () => {
    const { result, rerender } = renderHook(useAccountGeneration, {
      initialProps: null as string | null,
    });
    const after = (accountId: string | null) => {
      rerender(accountId);
      return result.current;
    };
    expect(result.current).toBe(0);
    expect(after('first')).toBe(0);
    expect(after('first')).toBe(0);
    expect(after('second')).toBe(1);
    expect(after(null)).toBe(2);
    expect(after('third')).toBe(2);
  });
});
