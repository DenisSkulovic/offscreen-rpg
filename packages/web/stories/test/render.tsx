import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';

/** The owner scope's client defaults; `retryDelay` only shortens the one transient retry. */
export function renderScoped(
  ui: ReactElement,
  mutationMeta?: Record<string, unknown>,
) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 1 },
      ...(mutationMeta && { mutations: { meta: mutationMeta } }),
    },
  });
  return {
    client,
    ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>),
  };
}
