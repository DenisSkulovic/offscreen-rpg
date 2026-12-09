'use client';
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
import { Button } from '@offscreen/design-system';

/**
 * Matches the Problem Details `status` and `code` on whatever a capability fetcher throws:
 * the session is gone (401) or it is no longer the one this scope was rendered for.
 */
function isOwnerRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 401 || (status === 409 && code === 'web_owner_changed');
}

/** `changed`: a page was rendered for another session. `refused`: the server said no. */
type Fence = 'changed' | 'refused';

type Scope = { ownerTag: string; fence(reason: Fence): void };

const ScopeContext = createContext<Scope | null>(null);

const reloadDocument = () => window.location.reload();

function createOwnerScope(ownerTag: string, show: (reason: Fence) => void) {
  const controller = new AbortController();
  const fence = (reason: Fence) => {
    if (controller.signal.aborted) {
      return;
    }
    controller.abort();
    void client.cancelQueries();
    client.clear();
    // Replacing the subtree hides private content and runs its effect cleanups.
    show(reason);
    // A changed session reloads once; the new document carries one identity throughout.
    // A refusal waits for the player, so a server that keeps refusing cannot loop.
    if (reason === 'changed') {
      reloadDocument();
    }
  };
  const onError = (error: unknown) => {
    if (isOwnerRefusal(error)) {
      fence('refused');
    }
  };
  const client = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    // No automatic replay; a capability opts a safe GET into its one transient retry.
    defaultOptions: {
      queries: { retry: false },
      // Handed to every mutation function, which checks it before each further effect.
      mutations: { retry: false, meta: { scope: controller.signal } },
    },
  });
  return { client, scope: { ownerTag, fence } satisfies Scope };
}

export type OwnerScopeProps = {
  /** The session incarnation this cache belongs to. Fixed for the life of the scope. */
  ownerTag: string;
  children: ReactNode;
};

/**
 * The one private query cache of a signed-in session incarnation. It is mounted in a layout,
 * which Next does not re-render on soft navigation, so each page confirms its own identity
 * with `PageIdentity`. A fenced scope never recovers: only a new document does.
 */
export function OwnerScope({ ownerTag, children }: OwnerScopeProps) {
  const [fenced, setFenced] = useState<Fence | null>(null);
  const [{ client, scope }] = useState(() =>
    createOwnerScope(ownerTag, setFenced),
  );
  return (
    <QueryClientProvider client={client}>
      <ScopeContext value={scope}>
        {fenced === null ? (
          children
        ) : fenced === 'changed' ? (
          <p role="status">Reloading your session…</p>
        ) : (
          <main className="mx-auto max-w-prose space-y-4 p-4">
            <p role="alert">
              Your session needs refreshing. Reload to continue securely.
            </p>
            <Button onClick={reloadDocument}>Reload</Button>
          </main>
        )}
      </ScopeContext>
    </QueryClientProvider>
  );
}

/**
 * Renders a page's private content only under the scope of the session it was rendered for.
 * Every authenticated page wraps its screen in this.
 */
export function PageIdentity({ ownerTag, children }: OwnerScopeProps) {
  const scope = use(ScopeContext);
  if (!scope) {
    throw new Error('PageIdentity requires OwnerScope');
  }
  const matches = scope.ownerTag === ownerTag;
  useLayoutEffect(() => {
    if (!matches) {
      scope.fence('changed');
    }
  }, [matches, scope]);
  return matches ? children : null;
}
