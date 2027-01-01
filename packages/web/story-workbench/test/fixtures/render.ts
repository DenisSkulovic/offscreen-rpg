import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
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

/*
 * By default `userEvent` arms a timer between the events of one action: time that every case pays,
 * and that a faked clock stretches to its next step. Nothing here depends on that pause.
 */
const press = (element: Element) =>
  userEvent.setup({ delay: null }).click(element);

export const click = (name: string) =>
  press(screen.getByRole('button', { name }));

/*
 * For what changes outside the page, as a sent request or a hook's result: `waitFor` looks again
 * when the page changes, and otherwise only every 50 ms.
 */
export const until = (check: () => void) => waitFor(check, { interval: 1 });

/** Picks the older attempt of the two that `steps` holds. */
export const pickOlder = async () => {
  await press(screen.getByRole('combobox', { name: 'Attempt' }));
  await press(await screen.findByRole('option', { name: 'Attempt 1: failed' }));
};

/** A line whose words stand in several elements, by its whole text. */
export const line = (value: string) =>
  screen.findByText((_, element) => element?.textContent === value, {
    selector: 'li, p',
  });

export const text = (value: string | RegExp) => screen.findByText(value);

export const cached = (client: QueryClient) =>
  client.getQueryCache().getAll().length;
