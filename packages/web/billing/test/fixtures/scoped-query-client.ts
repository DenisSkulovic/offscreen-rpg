import { OwnerScope } from '@offscreen/authn-web';
import { QueryClient, useQueryClient } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';

const inScope = (props: { children: ReactNode }) =>
  createElement(OwnerScope, { ownerTag: 'owner', ...props });

/**
 * A client with the policy of a real session scope (AW-20), taken from one so that no value is
 * copied. Only the wait before a retry is shorter; `scope` stands in for the scope's own signal.
 */
export function scopedQueryClient(scope = new AbortController().signal) {
  const { result, unmount } = renderHook(useQueryClient, { wrapper: inScope });
  const { queries, mutations } = result.current.getDefaultOptions();
  unmount();
  return new QueryClient({
    defaultOptions: {
      queries: { ...queries, retryDelay: 1 },
      mutations: { ...mutations, meta: { scope } },
    },
  });
}
