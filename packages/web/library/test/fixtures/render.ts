import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { ARCHIVE } from './archive';

export function visit(search: string) {
  window.history.replaceState(null, '', `${ARCHIVE}${search}`);
}

export const addressQuery = () => new URL(window.location.href).searchParams;

/** Renders under a query client of its own, which `rerender` keeps. */
export function renderWithClient(ui: ReactNode) {
  const client = scopedQueryClient();
  return render(ui, {
    wrapper: ({ children }) =>
      createElement(QueryClientProvider, { client }, children),
  });
}
