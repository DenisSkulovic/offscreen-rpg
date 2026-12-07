'use client';
// SPECIMEN ONLY. Candidate A1/B1: persistent provider, synchronous fence, page identity check.
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  use,
  useLayoutEffect,
  useState,
} from 'react';

export type Scope = {
  ownerTag: string;
  client: QueryClient;
  /** Aborted synchronously when this scope is known to be obsolete. */
  signal: AbortSignal;
  fence(): void;
};

const ScopeContext = createContext<Scope | null>(null);
export const useScope = () => use(ScopeContext)!;

function isOwnerRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 401 || (status === 409 && code === 'web_owner_changed');
}

export function CandidateOwnerScope({
  ownerTag,
  reload = () => window.location.reload(),
  children,
}: {
  ownerTag: string;
  reload?: () => void;
  children: ReactNode;
}) {
  const [fenced, setFenced] = useState(false);
  const [scope] = useState<Scope>(() => {
    const controller = new AbortController();
    const fence = () => {
      if (controller.signal.aborted) return;
      controller.abort();
      void client.cancelQueries();
      client.clear();
      // Unmounting the subtree conceals it and runs every effect cleanup (EventSource).
      setFenced(true);
      reload();
    };
    const onError = (error: unknown) => {
      if (isOwnerRefusal(error)) fence();
    };
    const client = new QueryClient({
      queryCache: new QueryCache({ onError }),
      mutationCache: new MutationCache({ onError }),
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false, meta: { scope: controller.signal } },
      },
    });
    return { ownerTag, client, signal: controller.signal, fence };
  });
  return (
    <QueryClientProvider client={scope.client}>
      <ScopeContext value={scope}>
        {fenced ? <p role="status">Reloading your session…</p> : children}
      </ScopeContext>
    </QueryClientProvider>
  );
}

/** Renders a freshly authenticated page only under the provider of the same incarnation. */
export function PageIdentity({
  ownerTag,
  children,
}: {
  ownerTag: string;
  children: ReactNode;
}) {
  const scope = useScope();
  const matches = scope.ownerTag === ownerTag;
  useLayoutEffect(() => {
    if (!matches) scope.fence();
  }, [matches, scope]);
  return matches ? children : null;
}
