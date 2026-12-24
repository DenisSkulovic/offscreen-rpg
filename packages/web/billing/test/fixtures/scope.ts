import type { BillingView } from '@offscreen/billing/schemas';
import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { billingOptions } from '../../src/queries';

function inScopeOf(client: QueryClient) {
  return function Scoped({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client }, children);
  };
}

/** A query client with the session scope's defaults: commands are handed its abort signal. */
export const scoped = (signal: AbortSignal) =>
  inScopeOf(scopedQueryClient(signal));

/** The scope of a page whose membership was read on the server. */
export function scopedWith(view: BillingView) {
  const client = scopedQueryClient();
  client.setQueryData(billingOptions('owner-tag-1').queryKey, view);
  return { client, wrapper: inScopeOf(client) };
}
