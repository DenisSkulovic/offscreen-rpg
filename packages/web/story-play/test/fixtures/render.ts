import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createElement, type ReactElement, type ReactNode } from 'react';

export const queryClient = (scope?: AbortSignal) =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0 },
      mutations: { retry: false, ...(scope && { meta: { scope } }) },
    },
  });

export const queryWrapper = (client: QueryClient) =>
  function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
    return createElement(QueryClientProvider, { client }, children);
  };

export function renderWithQuery(ui: ReactElement, client = queryClient()) {
  return { client, ...render(ui, { wrapper: queryWrapper(client) }) };
}
