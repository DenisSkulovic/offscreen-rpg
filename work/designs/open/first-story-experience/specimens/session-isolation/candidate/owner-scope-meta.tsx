'use client';
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';

/**
 * Matches the Problem Details `status` and `code` on whatever a capability fetcher throws:
 * the session is gone (401) or it is no longer the one this scope was rendered for.
 */
function isOwnerRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 401 || (status === 409 && code === 'web_owner_changed');
}

function createOwnerQueryClient(rebootstrap: () => void): QueryClient {
  // Refusal watermark: set synchronously, so concurrent refusals act only once.
  const scope = new AbortController();
  function onError(error: unknown) {
    if (scope.signal.aborted || !isOwnerRefusal(error)) return;
    scope.abort();
    void client.cancelQueries();
    client.clear();
    rebootstrap();
  }
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    // No automatic replay; a capability opts a safe GET into its one transient retry.
    defaultOptions: {
      queries: { retry: false },
      // Query hands `meta` to every mutation function: the continuation latch.
      mutations: { retry: false, meta: { scope: scope.signal } },
    },
  });
  return client;
}

export type OwnerScopeProps = {
  /** The session incarnation this cache belongs to; the mount site also uses it as `key`. */
  ownerTag: string;
  children: ReactNode;
};

/** The one private query cache of a signed-in session incarnation. */
export function OwnerScope({ children }: OwnerScopeProps) {
  const router = useRouter();
  const [client] = useState(() =>
    // Re-runs the server layout: a new tag remounts this scope, a lost session redirects.
    createOwnerQueryClient(() => router.refresh()),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
