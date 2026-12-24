import { describe, expect, it } from 'vitest';
import { scopeDefaults } from '../scope-defaults';
import { scopedQueryClient } from './index';

describe('scopedQueryClient', () => {
  it('AW-28 has the policy and the signal of the scope, and a shorter wait before a retry', () => {
    const { signal } = new AbortController();
    const { queries, mutations } = scopeDefaults(signal);
    expect(scopedQueryClient(signal).getDefaultOptions()).toEqual({
      queries: { ...queries, retryDelay: 1 },
      mutations,
    });
  });

  it('AW-28 hands commands a live signal when the test passes none', () => {
    const { mutations } = scopedQueryClient().getDefaultOptions();
    expect(mutations?.meta?.scope.aborted).toBe(false);
  });
});
