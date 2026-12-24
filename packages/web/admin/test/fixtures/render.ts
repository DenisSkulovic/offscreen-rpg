import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { scopedQueryClient } from './scoped-query-client';

/** Renders under a query client of its own, which `rerender` keeps. */
export function renderWithClient(ui: ReactNode, client = scopedQueryClient()) {
  return render(ui, {
    wrapper: ({ children }) =>
      createElement(QueryClientProvider, { client }, children),
  });
}
