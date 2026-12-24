'use client';

import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Button } from '@offscreen/design-system';
import { isOwnerRefusal } from '@offscreen/web-http';
import { type Fence, type Scope, ScopeContext } from '../hooks/use-page-scope';
import { scopeDefaults } from '../scope-defaults';

interface OwnerScopeProps {
  /** The session incarnation this cache belongs to. Fixed for the life of the scope. */
  ownerTag: string;
  children: ReactNode;
}

/**
 * The one private query cache of a signed-in session incarnation. It is mounted in a layout,
 * which Next does not re-render on soft navigation, so each page confirms its own identity
 * with `PageIdentity`. A fenced scope never recovers: only a new document does.
 */
export function OwnerScope({ ownerTag, children }: OwnerScopeProps) {
  const [ended, setEnded] = useState<Ended | null>(null);
  const [{ client, scope }] = useState(() =>
    createOwnerScope(ownerTag, setEnded),
  );
  return (
    <QueryClientProvider client={client}>
      <ScopeContext value={scope}>
        {ended === null ? children : <ScopeNotice ended={ended} />}
      </ScopeContext>
    </QueryClientProvider>
  );
}

/** Why the scope ended, and whether a command was still running, so its outcome is unknown. */
interface Ended {
  reason: Fence;
  commandUnknown: boolean;
}

function reloadDocument() {
  window.location.reload();
}

function createOwnerScope(ownerTag: string, show: (ended: Ended) => void) {
  const controller = new AbortController();
  const fence = (reason: Fence) => {
    if (controller.signal.aborted) {
      return;
    }
    const commandUnknown = client.isMutating() > 0;
    controller.abort();
    client.cancelQueries().catch(() => undefined);
    client.clear();
    // Replacing the subtree hides private content and runs its effect cleanups.
    show({ reason, commandUnknown });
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
    defaultOptions: scopeDefaults(controller.signal),
  });
  return { client, scope: { ownerTag, fence } satisfies Scope };
}

/** Takes focus when shown, so a keyboard or screen reader user lands on it. */
function focusOnMount(element: HTMLElement | null) {
  element?.focus();
}

function ScopeNotice({ ended }: Readonly<{ ended: Ended }>) {
  const unknown = ended.commandUnknown ? (
    <p>Your last change may or may not have taken effect.</p>
  ) : null;
  if (ended.reason === 'changed') {
    return (
      <div role="status" tabIndex={-1} ref={focusOnMount}>
        <p>Reloading your session…</p>
        {unknown}
      </div>
    );
  }
  return (
    <main className="mx-auto max-w-prose space-y-4 p-4">
      <div role="alert" tabIndex={-1} ref={focusOnMount}>
        <p>Your session needs refreshing. Reload to continue securely.</p>
        {unknown}
      </div>
      <Button onClick={reloadDocument}>Reload</Button>
    </main>
  );
}
