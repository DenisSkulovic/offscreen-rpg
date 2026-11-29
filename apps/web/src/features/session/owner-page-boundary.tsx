'use client';

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { createBrowserQueryClient } from '@/src/shared/api/query-client';
import { clearStorySnapshotEpochs } from '@/src/shared/api/story-snapshot-write';
import {
  OwnerFence,
  OwnerFenceContext,
  associateClientFence,
  createOwnerFence,
  releaseClientFence,
  useWebOwner,
  type OwnerRef,
} from '@/src/shared/api/web-owner';
import {
  isOwnerLifecycleActive,
  registerOwnerCoordinator,
  revalidateAndResume,
  runOwnerLifecycle,
  type LifecycleKind,
  type OwnerEndReason,
} from '@/src/shared/api/web-transport';
import { DEFAULT_SAFE_ENTRY, signInHrefFor } from './safe-entry-destination';

/** Minimum spacing between ordinary renewal attempts (timestamp set before start). */
export const RENEWAL_COOLDOWN_MS = 60_000;
export const OWNER_BASE_HINT_CHANNEL = 'offscreen-owner-base';
export const OWNER_STAFF_HINT_CHANNEL = 'offscreen-owner-staff';
const STAFF_ENTRY = '/control/enter';

const BASE_KINDS: ReadonlySet<string> = new Set(['renew', 'sign-out']);
const STAFF_KINDS: ReadonlySet<string> = new Set(['staff-enter', 'staff-exit']);

/** Document-local set of mounted fences (not a current-principal global). */
const mountedFences = new Set<OwnerFence>();

export type OwnerCoordinatorSnapshot = Readonly<{
  busy: boolean;
  ended: OwnerEndReason | null;
}>;

type HintMessage = { kind?: unknown; phase?: unknown };

/**
 * Keyed-owner coordinator. Held by the keyed shell outside the gated private
 * descendants, so unmount/remount of children and StrictMode effect rehearsal
 * never start a second flight. Scheduling lives here, never in components.
 */
export class OwnerCoordinator {
  readonly fence: OwnerFence;
  readonly queryClient: QueryClient;
  generation = 0;

  private readonly registrations = new Set<object>();
  private redirectOnExpiry = true;
  private initialScheduled = false;
  private pendingInitial = false;
  private attached = false;
  private lastAttempt = Number.NEGATIVE_INFINITY;
  private renewFlight: Promise<void> | null = null;
  private observeFlight: Promise<void> | null = null;
  private observeAbort: AbortController | null = null;
  private hinted = false;
  private ended: OwnerEndReason | null = null;
  private disposed = false;
  private snapshot: OwnerCoordinatorSnapshot = Object.freeze({ busy: false, ended: null });
  private readonly listeners = new Set<() => void>();
  private channels: Partial<Record<'base' | 'staff', BroadcastChannel>> = {};

  constructor(
    ref: OwnerRef,
    private readonly now: () => number = Date.now,
  ) {
    this.fence = createOwnerFence(ref);
    this.queryClient = createBrowserQueryClient();
    associateClientFence(this.queryClient, this.fence);
    this.fence.onSuspend(() => {
      void this.queryClient.cancelQueries();
    });
    this.fence.onRetire(() => {
      void this.queryClient.cancelQueries();
      this.queryClient.clear();
      clearStorySnapshotEpochs(this.queryClient);
      releaseClientFence(this.queryClient);
    });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): OwnerCoordinatorSnapshot => this.snapshot;

  private publish() {
    const busy = !!this.renewFlight || !!this.observeFlight || this.hinted;
    if (busy === this.snapshot.busy && this.ended === this.snapshot.ended) return;
    this.snapshot = Object.freeze({ busy, ended: this.ended });
    for (const listener of [...this.listeners]) listener();
  }

  /** Effect setup: join the document registry and the transport hooks. */
  attach(): () => void {
    this.disposed = false;
    this.attached = true;
    mountedFences.add(this.fence);
    const unregister = registerOwnerCoordinator(this.fence, {
      mountedFences: () => [...mountedFences],
      ownerEnded: (fence, reason) => {
        if (fence === this.fence) this.handleEnded(reason);
      },
      navigate: (destination) => window.location.assign(destination),
      lifecycleHint: (kind, phase) => this.postHint(kind, phase),
    });
    if (this.pendingInitial) {
      this.pendingInitial = false;
      this.tryRenew();
    }
    return () => {
      this.attached = false;
      unregister();
    };
  }

  /** Terminal teardown after a real unmount or key change. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.observeAbort?.abort();
    this.fence.retire();
    mountedFences.delete(this.fence);
  }

  /** Called by SessionRefresh-style descendants; returns unregister. */
  registerRenewal(redirectOnExpiry: boolean): () => void {
    const token = {};
    this.registrations.add(token);
    this.redirectOnExpiry = redirectOnExpiry;
    if (this.fence.ref.purpose === 'player' && !this.initialScheduled) {
      this.initialScheduled = true;
      if (this.attached) this.tryRenew();
      else this.pendingInitial = true;
    }
    return () => {
      this.registrations.delete(token);
    };
  }

  /**
   * Start one ordinary renewal if eligible. The attempt timestamp is set
   * before starting; the transport permit performs the synchronous suspension.
   */
  private tryRenew(): boolean {
    if (
      this.fence.ref.purpose !== 'player' ||
      this.registrations.size === 0 ||
      this.renewFlight ||
      this.fence.getState() !== 'active' ||
      isOwnerLifecycleActive()
    ) {
      return false;
    }
    const at = this.now();
    if (at - this.lastAttempt < RENEWAL_COOLDOWN_MS) return false;
    this.lastAttempt = at;
    let flight: Promise<unknown>;
    try {
      flight = runOwnerLifecycle(this.fence.capture(), 'renew');
    } catch {
      return false;
    }
    const tracked: Promise<void> = flight
      .then(
        () => undefined,
        () => undefined, // transport already retired or kept the owner suspended
      )
      .finally(() => {
        if (this.renewFlight === tracked) this.renewFlight = null;
        this.publish();
      });
    this.renewFlight = tracked;
    this.publish();
    return true;
  }

  /** Focus / visible / pageshow intake (no periodic timer). */
  wake() {
    if (this.disposed || this.fence.getState() === 'retired') return;
    if (this.renewFlight || this.observeFlight) return; // coalesce into the flight
    // Eligibility is decided before any suspension.
    if (this.tryRenew()) return;
    this.observe();
  }

  /** Observation only; never starts renewal. Also the explicit retry. */
  observe() {
    if (
      this.disposed ||
      this.observeFlight ||
      this.renewFlight ||
      isOwnerLifecycleActive() ||
      this.fence.getState() === 'retired'
    ) {
      return;
    }
    this.observeAbort = new AbortController();
    const tracked: Promise<void> = revalidateAndResume(this.fence, this.observeAbort.signal)
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        if (this.observeFlight === tracked) this.observeFlight = null;
        this.publish();
      });
    this.observeFlight = tracked;
    this.publish();
  }

  private handleEnded(reason: OwnerEndReason) {
    this.ended = reason;
    this.publish();
    if (this.fence.ref.purpose === 'player' && this.redirectOnExpiry) {
      window.location.replace(
        signInHrefFor(`${window.location.pathname}${window.location.search}`),
      );
    }
  }

  /** Render admission failure: hide, retire and hard-navigate to a safe entry. */
  mismatch() {
    if (this.fence.getState() === 'retired') return;
    this.fence.retire();
    this.ended = 'changed';
    this.publish();
    window.location.replace(
      this.fence.ref.purpose === 'staff' ? STAFF_ENTRY : DEFAULT_SAFE_ENTRY,
    );
  }

  /* ------------------------------ channel hints ----------------------------- */

  openChannels() {
    if (typeof BroadcastChannel === 'undefined') return;
    const open = (name: string) => {
      const channel = new BroadcastChannel(name);
      channel.onmessage = (event: MessageEvent<HintMessage>) =>
        this.receiveHint(event.data);
      return channel;
    };
    this.channels = {
      base: open(OWNER_BASE_HINT_CHANNEL),
      staff: open(OWNER_STAFF_HINT_CHANNEL),
    };
  }

  closeChannels() {
    for (const channel of Object.values(this.channels)) channel?.close();
    this.channels = {};
  }

  private postHint(kind: LifecycleKind, phase: 'start' | 'settled') {
    const channel = BASE_KINDS.has(kind) ? this.channels.base : this.channels.staff;
    channel?.postMessage({ kind, phase }); // kind only: never a tag or token
  }

  /** A hint is not a lock or credential: suspend, later observe, never renew. */
  private receiveHint(data: HintMessage | null | undefined) {
    const kind = typeof data?.kind === 'string' ? data.kind : '';
    const phase = data?.phase;
    const base = BASE_KINDS.has(kind);
    if (!base && !STAFF_KINDS.has(kind)) return;
    if (phase !== 'start' && phase !== 'settled') return;
    if (!base && this.fence.ref.purpose !== 'staff') return;
    if (this.disposed || this.fence.getState() === 'retired') return;
    if (phase === 'start') {
      this.hinted = true;
      this.fence.suspend();
      this.publish();
      return;
    }
    this.hinted = false;
    this.publish();
    this.observe();
  }

  /** Cross-tab logout: hide and independently observe. */
  observeAfterSiblingLogout() {
    if (this.fence.getState() === 'retired') return;
    this.fence.suspend();
    this.observe();
  }
}

/* --------------------------------- contexts -------------------------------- */

const OwnerCoordinatorContext = createContext<OwnerCoordinator | null>(null);

function useOwnerCoordinator(): OwnerCoordinator {
  const coordinator = useContext(OwnerCoordinatorContext);
  if (!coordinator) throw new Error('Owner coordination requires a keyed owner provider');
  return coordinator;
}

/**
 * Registration for ordinary renewal (used by SessionRefresh in NEXT-E1-13).
 * Schedules at most the one initial renewal; wake events are scheduled by the
 * provider, not by the registering component.
 */
export function useOwnerRenewalRegistration(redirectOnExpiry = true): void {
  const coordinator = useOwnerCoordinator();
  useEffect(
    () => coordinator.registerRenewal(redirectOnExpiry),
    [coordinator, redirectOnExpiry],
  );
}

const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

/* ----------------------------------- shell ---------------------------------- */

export type OwnerShellLogout = Readonly<{
  channel: string;
  type: string;
  flush: (queryClient: QueryClient) => void;
}>;

function NeutralOwnerState({
  status,
  onRetry,
}: {
  status: 'pending' | 'unavailable' | 'denied';
  onRetry?: () => void;
}) {
  if (status === 'pending') {
    return <p role="status">Checking your session…</p>;
  }
  if (status === 'denied') {
    return <p role="status">This private page is no longer available.</p>;
  }
  return (
    <div role="status">
      <p>Private content is temporarily unavailable.</p>
      {onRetry ? (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      ) : null}{' '}
      <button type="button" onClick={() => window.location.reload()}>
        Reload page
      </button>
    </div>
  );
}

/**
 * Keyed child of a provider: render it with `key={purpose:tag}` so a different
 * owner is a different fence, client and coordinator. Not for direct reuse
 * across owners.
 */
export function OwnerShell({
  purpose,
  tag,
  logout,
  children,
}: {
  purpose: OwnerRef['purpose'];
  tag: string;
  logout: OwnerShellLogout;
  children: ReactNode;
}) {
  const [coordinator] = useState(() => new OwnerCoordinator({ purpose, tag }));
  const { fence } = coordinator;
  const { state } = useFenceState(fence);
  const { busy, ended } = useSyncExternalStore(
    coordinator.subscribe,
    coordinator.getSnapshot,
    coordinator.getSnapshot,
  );
  const { queryClient } = coordinator;

  useEffect(() => {
    // StrictMode rehearsal re-runs setup synchronously; only a cleanup that is
    // not followed by a new setup in the same turn is a real unmount.
    const generation = (coordinator.generation += 1);
    const detach = coordinator.attach();
    coordinator.openChannels();

    const onWake = () => coordinator.wake();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') coordinator.wake();
    };
    window.addEventListener('focus', onWake);
    window.addEventListener('pageshow', onWake);
    document.addEventListener('visibilitychange', onVisibility);

    let logoutChannel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      logoutChannel = new BroadcastChannel(logout.channel);
      logoutChannel.onmessage = (event: MessageEvent<{ type?: string }>) => {
        if (event.data?.type !== logout.type) return;
        // Sibling tab: clear locally without re-broadcasting.
        logout.flush(queryClient);
        coordinator.observeAfterSiblingLogout();
      };
    }

    return () => {
      window.removeEventListener('focus', onWake);
      window.removeEventListener('pageshow', onWake);
      document.removeEventListener('visibilitychange', onVisibility);
      logoutChannel?.close();
      coordinator.closeChannels();
      detach();
      queueMicrotask(() => {
        if (coordinator.generation === generation) coordinator.dispose();
      });
    };
  }, [coordinator, logout, queryClient]);

  let body: ReactNode;
  if (ended) {
    body = <NeutralOwnerState status="denied" />;
  } else if (state === 'active') {
    body = children;
  } else if (state === 'retired' || busy) {
    body = <NeutralOwnerState status="pending" />;
  } else {
    body = <NeutralOwnerState status="unavailable" onRetry={() => coordinator.observe()} />;
  }

  return (
    <OwnerFenceContext.Provider value={fence}>
      <OwnerCoordinatorContext.Provider value={coordinator}>
        <QueryClientProvider client={queryClient}>{body}</QueryClientProvider>
      </OwnerCoordinatorContext.Provider>
    </OwnerFenceContext.Provider>
  );
}

/** Fence state for the shell itself (above the context it provides). */
function useFenceState(fence: OwnerFence) {
  const snap = useSyncExternalStore(fence.subscribe, fence.getSnapshot, fence.getSnapshot);
  return snap;
}

/* ------------------------------- page boundary ------------------------------ */

/**
 * Compares the page's purpose/tag with the mounted owner synchronously during
 * render, before children (including HydrationBoundary) mount. A mismatch
 * renders a neutral subtree and retires + navigates in a layout effect; it
 * never updates state during render or mounts the wrong private children.
 */
export function OwnerPageBoundary({
  purpose,
  tag,
  children,
}: {
  purpose: OwnerRef['purpose'];
  tag: string;
  children: ReactNode;
}) {
  const { ref } = useWebOwner();
  const coordinator = useOwnerCoordinator();
  const mismatch = ref.purpose !== purpose || ref.tag !== tag;
  useIsomorphicLayoutEffect(() => {
    if (mismatch) coordinator.mismatch();
  }, [mismatch, coordinator]);
  if (mismatch) return <NeutralOwnerState status="pending" />;
  return <>{children}</>;
}
