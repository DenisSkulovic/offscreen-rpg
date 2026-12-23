import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { expect } from 'vitest';

/** The owner scope's client defaults; `retryDelay` only shortens the one transient retry. */
export function scopedClient(mutationMeta?: Record<string, unknown>) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 1 },
      ...(mutationMeta && { mutations: { meta: mutationMeta } }),
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  return { client, wrapper };
}

export function renderScoped(
  ui: ReactElement,
  mutationMeta?: Record<string, unknown>,
) {
  const { client, wrapper } = scopedClient(mutationMeta);
  return { client, ...render(ui, { wrapper }) };
}

export function renderScopedHook<T>(
  hook: () => T,
  mutationMeta?: Record<string, unknown>,
  reactStrictMode = false,
) {
  const { client, wrapper } = scopedClient(mutationMeta);
  return { client, ...renderHook(hook, { wrapper, reactStrictMode }) };
}

export const closed = () =>
  waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });

/** Pasted, because typing renders the whole form once for each character. */
export async function write(
  user: ReturnType<typeof userEvent.setup>,
  field: HTMLElement,
  text: string,
) {
  await user.click(field);
  await user.paste(text);
}
