'use client';

import type { ReactNode } from 'react';
import { usePageScope } from '../hooks/use-page-scope';

interface PageIdentityProps {
  /** The session incarnation the page was rendered for. */
  ownerTag: string;
  children: ReactNode;
}

/**
 * Renders a page's private content only under the scope of the session it was rendered for.
 * Every authenticated page wraps its screen in this.
 */
export function PageIdentity({ ownerTag, children }: PageIdentityProps) {
  const isCurrent = usePageScope(ownerTag);
  return isCurrent ? children : null;
}
