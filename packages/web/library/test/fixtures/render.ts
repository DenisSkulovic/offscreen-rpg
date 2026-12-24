import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { focusManager, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { RouterContext } from 'next/dist/shared/lib/router-context.shared-runtime';
import mitt from 'next/dist/shared/lib/mitt';
import { createElement, type ReactNode } from 'react';
import { vi } from 'vitest';
import { ARCHIVE } from './archive';

export function visit(search: string) {
  window.history.replaceState(null, '', `${ARCHIVE}${search}`);
}

/** The reader comes back to the window, which reads again whatever is stale. */
export function returnToWindow() {
  focusManager.setFocused(false);
  focusManager.setFocused(true);
}

export const addressQuery = () => new URL(window.location.href).searchParams;

/**
 * Outside Next's build, `Link` handles a click only below a router. This one reaches nothing:
 * the archive never asks the router to go to a selection.
 */
export const navigate = vi.fn();
const unused = () => undefined;
const router = {
  route: '',
  pathname: '',
  query: {},
  asPath: '',
  basePath: '',
  isLocaleDomain: false,
  isFallback: false,
  isReady: true,
  isPreview: false,
  events: mitt(),
  push: navigate,
  replace: navigate,
  prefetch: () => Promise.resolve(),
  reload: unused,
  back: unused,
  forward: unused,
  beforePopState: unused,
};

export function WithRouter({ children }: { children: ReactNode }) {
  return createElement(RouterContext.Provider, { value: router }, children);
}

/** Renders under a query client of its own, which `rerender` keeps. */
export function renderWithClient(ui: ReactNode) {
  const client = scopedQueryClient();
  const view = render(ui, {
    wrapper: ({ children }) =>
      createElement(
        WithRouter,
        null,
        createElement(QueryClientProvider, { client }, children),
      ),
  });
  return { client, ...view };
}
