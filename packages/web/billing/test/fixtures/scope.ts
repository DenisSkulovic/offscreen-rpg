import {
  MutationCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { createElement, type ReactNode, StrictMode } from 'react';

/** A query client as the session scope configures it: commands are handed its abort signal. */
export function scoped(signal: AbortSignal) {
  const client = new QueryClient({
    mutationCache: new MutationCache(),
    defaultOptions: { mutations: { meta: { scope: signal } } },
  });
  return function Scoped({ children }: { children: ReactNode }) {
    return createElement(
      StrictMode,
      null,
      createElement(QueryClientProvider, { client }, children),
    );
  };
}
