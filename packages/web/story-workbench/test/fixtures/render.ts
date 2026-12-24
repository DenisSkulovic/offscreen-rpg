import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, type ReactElement, type ReactNode } from 'react';

export const providing = (client: QueryClient) =>
  function Providing({ children }: Readonly<{ children: ReactNode }>) {
    return createElement(QueryClientProvider, { client }, children);
  };

export function renderWithClient(
  element: ReactElement,
  client = scopedQueryClient(),
) {
  return { client, ...render(element, { wrapper: providing(client) }) };
}

export const click = (name: string) =>
  userEvent.click(screen.getByRole('button', { name }));

/** Picks the older attempt of the two that `steps` holds. */
export const pickOlder = async () => {
  await userEvent.click(screen.getByRole('combobox', { name: 'Attempt' }));
  await userEvent.click(
    await screen.findByRole('option', { name: 'Attempt 1: failed' }),
  );
};

/** A line whose words stand in several elements, by its whole text. */
export const line = (value: string) =>
  screen.findByText((_, element) => element?.textContent === value, {
    selector: 'li, p',
  });

export const text = (value: string | RegExp) => screen.findByText(value);

export const cached = (client: QueryClient) =>
  client.getQueryCache().getAll().length;
