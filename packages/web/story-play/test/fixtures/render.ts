import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createElement, type ReactElement, type ReactNode } from 'react';

export const queryWrapper = (client: QueryClient) =>
  function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
    return createElement(QueryClientProvider, { client }, children);
  };

export function renderWithQuery(
  ui: ReactElement,
  client = scopedQueryClient(),
) {
  return { client, ...render(ui, { wrapper: queryWrapper(client) }) };
}
