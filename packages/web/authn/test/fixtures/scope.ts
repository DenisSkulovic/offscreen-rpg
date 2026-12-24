import { QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode, useState } from 'react';
import { scopedQueryClient } from '../../src/testing';

/** The query client of a session scope around what a case renders. */
export function Scoped({ children }: { children: ReactNode }) {
  const [client] = useState(() => scopedQueryClient());
  return createElement(QueryClientProvider, { client }, children);
}
