import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { storyViewOptions } from '../../src/queries';
import { OWNER, STORY } from './story';

export const queryWrapper = (client: QueryClient) =>
  function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
    return createElement(QueryClientProvider, { client }, children);
  };

/**
 * A client that has read the story, so that what is rendered on it does not read it on mount:
 * StrictMode starts such a read twice, and a case that counts reads would count both.
 */
export async function clientWithStory(client = scopedQueryClient()) {
  await client.query(storyViewOptions(OWNER, STORY));
  return client;
}

export function renderWithQuery(
  ui: ReactElement,
  client = scopedQueryClient(),
) {
  return { client, ...render(ui, { wrapper: queryWrapper(client) }) };
}
