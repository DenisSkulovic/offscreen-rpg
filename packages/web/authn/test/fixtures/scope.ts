import { QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode, useState } from 'react';
import { ScopeContext } from '../../src/hooks/use-page-scope';
import { scopedQueryClient } from '../../src/testing';
import { currentUser } from './users';

/** The scope of the signed-in page, for a case that does not end it. */
export const PAGE_SCOPE = {
  ownerTag: currentUser().ownerTag,
  fence: () => undefined,
  signedOut: () => undefined,
};

/** The query client of a session scope around what a case renders. */
export function Scoped({ children }: { children: ReactNode }) {
  const [client] = useState(() => scopedQueryClient());
  return createElement(
    QueryClientProvider,
    { client },
    createElement(ScopeContext, { value: PAGE_SCOPE }, children),
  );
}
