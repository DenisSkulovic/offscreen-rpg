'use client';

import { createContext, type ReactNode, use, useLayoutEffect } from 'react';

/** `changed`: a page was rendered for another session. `refused`: the server said no. */
export type Fence = 'changed' | 'refused';

export interface Scope {
  ownerTag: string;
  fence(reason: Fence): void;
}

export const ScopeContext = createContext<Scope | null>(null);

interface PageIdentityProps {
  /** The session incarnation the page was rendered for. */
  ownerTag: string;
  children: ReactNode;
}

/**
 * Renders a page's private content only under the scope of the session it was rendered for; a page
 * of another session ends the scope. Every authenticated page wraps its screen in this.
 */
export function PageIdentity({ ownerTag, children }: PageIdentityProps) {
  const scope = use(ScopeContext);
  if (!scope) {
    throw new Error('PageIdentity requires OwnerScope');
  }
  const isCurrent = scope.ownerTag === ownerTag;
  useLayoutEffect(() => {
    if (!isCurrent) {
      scope.fence('changed');
    }
  }, [isCurrent, scope]);
  return isCurrent ? children : null;
}
