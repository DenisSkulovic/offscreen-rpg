'use client';

import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useState,
} from 'react';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Page,
  PageHeader,
} from '@offscreen/design-system';
import { isOwnerRefusal } from '@offscreen/web-http';
import {
  type Fence,
  type Scope,
  ScopeContext,
  useListening,
} from '../hooks/use-page-scope';
import { scopeDefaults } from '../scope-defaults';

/** What the host is told of the end of a session. Fixed for the life of the scope. */
interface Host {
  /** A sign-out on purpose is confirmed. */
  onSignedOut?: (() => void) | undefined;
  /** The sentence about what was kept of this page, for the notice of an ended scope. */
  describeKept?: (() => string | null) | undefined;
}

interface OwnerScopeProps extends Host {
  /** The session incarnation this cache belongs to. Fixed for the life of the scope. */
  ownerTag: string;
  children: ReactNode;
}

/**
 * The one private query cache of a signed-in session incarnation. It is mounted in a layout,
 * which Next does not re-render on soft navigation, so each page confirms its own identity
 * with `PageIdentity`. A fenced scope never recovers: only a new document does.
 */
export function OwnerScope({ ownerTag, children, ...host }: OwnerScopeProps) {
  const [ended, setEnded] = useState<Ended | null>(null);
  const [{ client, scope, listen }] = useState(() =>
    createOwnerScope(ownerTag, setEnded, host),
  );
  useListening(listen);
  return (
    <QueryClientProvider client={client}>
      <ScopeContext value={scope}>
        {ended === null ? children : <ScopeNotice ended={ended} />}
      </ScopeContext>
    </QueryClientProvider>
  );
}

/**
 * Why the scope ended, whether a command was still running, so its outcome is unknown, and what
 * the host says it kept.
 */
interface Ended {
  reason: Fence;
  commandUnknown: boolean;
  kept: string | null;
}

function reloadDocument() {
  window.location.reload();
}

/**
 * The tabs of one browser tell each other the owner tag of a session that a page has opened, or
 * `null` for a session that has ended: nothing else (AW-31, AW-40).
 */
const TABS = 'offscreen.session';

/** This scope's place among the tabs of the browser. */
function createTabs(ownerTag: string, end: () => void, signOut: () => void) {
  let open: BroadcastChannel | null = null;
  return {
    /** Hears the other tabs, and tells them that a page of this session has opened. */
    listen: () => {
      const channel = new BroadcastChannel(TABS);
      channel.onmessage = ({ data }) => {
        // Before the scope ends, so that its notice says nothing of what is now gone.
        if (data === null) {
          signOut();
        }
        if (data !== ownerTag) {
          end();
        }
      };
      channel.postMessage(ownerTag);
      open = channel;
      return () => {
        channel.close();
        open = null;
      };
    },
    signedOut: () => {
      // Through this scope's own channel where it is open, which does not hear itself.
      const channel = open ?? new BroadcastChannel(TABS);
      channel.postMessage(null);
      if (channel !== open) {
        channel.close();
      }
    },
  };
}

function createOwnerScope(
  ownerTag: string,
  show: Dispatch<SetStateAction<Ended | null>>,
  { onSignedOut, describeKept }: Host,
) {
  const controller = new AbortController();
  const fence = (reason: Fence) => {
    if (controller.signal.aborted) {
      return;
    }
    const commandUnknown = client.isMutating() > 0;
    // One that reloads by itself shows its notice for a moment only (AW-42).
    const kept = reason === 'changed' ? null : (describeKept?.() ?? null);
    controller.abort();
    client.cancelQueries().catch(() => undefined);
    client.clear();
    // Replacing the subtree hides private content and runs its effect cleanups.
    show({ reason, commandUnknown, kept });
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
  const tabs = createTabs(
    ownerTag,
    () => {
      fence('refused');
    },
    () => {
      onSignedOut?.();
      // A scope that had already ended may have said that something was kept.
      show((ended) => ended && { ...ended, kept: null });
    },
  );
  const signedOut = () => {
    onSignedOut?.();
    tabs.signedOut();
  };
  return {
    client,
    scope: { ownerTag, fence, signedOut } satisfies Scope,
    listen: tabs.listen,
  };
}

/** Takes focus when shown, so a keyboard or screen reader user lands on it. */
function focusOnMount(element: HTMLElement | null) {
  element?.focus();
}

function ScopeNotice({ ended }: { ended: Ended }) {
  const isReloading = ended.reason === 'changed';
  return (
    <Page width="prose">
      <PageHeader
        title={isReloading ? 'Reloading this page' : 'Reload this page'}
      />
      <Alert
        role={isReloading ? 'status' : 'alert'}
        tabIndex={-1}
        ref={focusOnMount}
      >
        <AlertTitle>
          {isReloading
            ? 'Reloading your session…'
            : 'Your session needs refreshing. Reload to continue securely.'}
        </AlertTitle>
        {ended.commandUnknown && (
          <AlertDescription>
            Your last change may or may not have taken effect.
          </AlertDescription>
        )}
        {ended.kept !== null && (
          <AlertDescription>{ended.kept}</AlertDescription>
        )}
      </Alert>
      {!isReloading && <Button onClick={reloadDocument}>Reload</Button>}
    </Page>
  );
}
