'use client';

import { createContext, use, useLayoutEffect } from 'react';

/** `changed`: a page was rendered for another session. `refused`: the server said no. */
export type Fence = 'changed' | 'refused';

export interface Scope {
  ownerTag: string;
  fence(reason: Fence): void;
}

export const ScopeContext = createContext<Scope | null>(null);

/** Whether a page rendered for this session belongs to the scope around it; one that does not ends the scope. */
export function usePageScope(ownerTag: string): boolean {
  const scope = use(ScopeContext);
  if (!scope) {
    throw new Error('PageIdentity requires OwnerScope');
  }
  const matches = scope.ownerTag === ownerTag;
  useLayoutEffect(() => {
    if (!matches) {
      scope.fence('changed');
    }
  }, [matches, scope]);
  return matches;
}
