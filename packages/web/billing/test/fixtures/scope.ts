import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode, StrictMode } from 'react';

/** A query client with the session scope's defaults: commands are handed its abort signal. */
export function scoped(signal: AbortSignal) {
  const client = scopedQueryClient(signal);
  return function Scoped({ children }: { children: ReactNode }) {
    return createElement(
      StrictMode,
      null,
      createElement(QueryClientProvider, { client }, children),
    );
  };
}
