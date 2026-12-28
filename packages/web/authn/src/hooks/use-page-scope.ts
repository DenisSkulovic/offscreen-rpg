'use client';

import { createContext, use, useLayoutEffect } from 'react';

/** `changed`: a page was rendered for another session. `refused`: the server said no. */
export type Fence = 'changed' | 'refused';

export interface Scope {
  ownerTag: string;
  fence(reason: Fence): void;
}

export const ScopeContext = createContext<Scope | null>(null);

/** The scope around what renders; `consumer` names who cannot do without one. */
export function useScope(consumer: string): Scope {
  const scope = use(ScopeContext);
  if (!scope) {
    throw new Error(`${consumer} requires OwnerScope`);
  }
  return scope;
}

/** Whether a page belongs to the current scope; a page of another session ends the scope. */
export function usePageScope(ownerTag: string): boolean {
  const scope = useScope('PageIdentity');
  const isCurrent = scope.ownerTag === ownerTag;
  useLayoutEffect(() => {
    if (!isCurrent) {
      scope.fence('changed');
    }
  }, [isCurrent, scope]);
  return isCurrent;
}
