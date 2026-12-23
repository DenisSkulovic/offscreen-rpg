import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, type ReactElement, type ReactNode } from 'react';

export const providing = (client: QueryClient) =>
  function Providing({ children }: Readonly<{ children: ReactNode }>) {
    return createElement(QueryClientProvider, { client }, children);
  };

export function renderWithClient(
  element: ReactElement,
  client = new QueryClient(),
) {
  return { client, ...render(element, { wrapper: providing(client) }) };
}

export const click = (name: string) =>
  userEvent.click(screen.getByRole('button', { name }));

export const text = (value: string | RegExp) => screen.findByText(value);

export const cached = (client: QueryClient) =>
  client.getQueryCache().getAll().length;
