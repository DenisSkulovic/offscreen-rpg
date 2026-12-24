import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { expect } from 'vitest';

function scopedClient(scope?: AbortSignal) {
  const client = scopedQueryClient(scope);
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  return { client, wrapper };
}

export function renderScoped(ui: ReactElement, scope?: AbortSignal) {
  const { client, wrapper } = scopedClient(scope);
  return { client, ...render(ui, { wrapper }) };
}

export function renderScopedHook<T>(
  hook: () => T,
  scope?: AbortSignal,
  reactStrictMode = false,
) {
  const { client, wrapper } = scopedClient(scope);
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
