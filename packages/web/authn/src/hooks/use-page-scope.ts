'use client';

import { createContext, use, useEffect, useLayoutEffect } from 'react';

/**
 * `changed`: a page was rendered for another session. `refused`: the session is over, as the server
 * or another tab said.
 */
export type Fence = 'changed' | 'refused';

export interface Scope {
  ownerTag: string;
  fence(reason: Fence): void;
  /** Tells the other tabs that the session has ended. */
  signedOut(): void;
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

/** Lets a scope hear the other tabs for as long as it is mounted. */
export function useListening(listen: () => () => void): void {
  useEffect(() => listen(), [listen]);
}
