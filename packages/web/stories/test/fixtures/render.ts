import { scopedQueryClient } from '@offscreen/authn-web/testing';
import {
  dehydrate,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import type { StorySummary } from '@offscreen/story-play/schemas';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { expect } from 'vitest';
import { storyListOptions } from '../../src/queries';

/** What a page passes to its `HydrationBoundary` once the server read these stories. */
export function readOnServer(ownerTag: string, items: StorySummary[]) {
  const client = new QueryClient();
  client.setQueryData(storyListOptions(ownerTag).queryKey, {
    pages: [{ items }],
    pageParams: [undefined],
  });
  return dehydrate(client);
}

function scopedClient(scope?: AbortSignal) {
  const client = scopedQueryClient(scope);
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  return { client, wrapper };
}

/** `seed` fills the cache before the first render, as if it had been read. */
export function renderScoped(
  ui: ReactElement,
  scope?: AbortSignal,
  seed?: (client: QueryClient) => void,
) {
  const { client, wrapper } = scopedClient(scope);
  seed?.(client);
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

/** Whether the browser would ask before it leaves the page. */
export function asksBeforeLeaving() {
  const leave = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(leave);
  return leave.defaultPrevented;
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
