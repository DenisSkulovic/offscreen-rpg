import { createContext, useContext, useSyncExternalStore } from 'react';
import type { QueryClient } from '@tanstack/react-query';

/**
 * Browser-safe, memory-only private owner contract (NEXT-E1 INTERFACES E/F1).
 * No browser storage, no module-global current owner, no default/fixture owner.
 */
export type OwnerRef = Readonly<{ purpose: 'player' | 'staff'; tag: string }>;

export type OwnerFenceState = 'active' | 'suspended' | 'retired';

export type OwnerCapture = Readonly<{
  fence: OwnerFence;
  ref: OwnerRef;
  activation: number;
}>;

/**
 * Immutable external-store snapshot. `renderCapture` is stable for one activation
 * (created at the initial activation, replaced only by same-tag reactivation) and
 * is safe for render-time query-option construction. After suspension/retirement
 * it remains as an invalid historical value: dispatch and completion reject it.
 * `activeCapture` is the same value while active and null otherwise.
 */
export type OwnerFenceSnapshot = Readonly<{
  state: OwnerFenceState;
  activation: number;
  renderCapture: OwnerCapture;
  activeCapture: OwnerCapture | null;
}>;

export class WebOwnerInactive extends Error {
  readonly code = 'web_owner_inactive';
  constructor(message = 'Private owner is not active') {
    super(message);
    this.name = 'WebOwnerInactive';
  }
}

/** One instance per mounted keyed shell. The ref is immutable; the tag never changes. */
export class OwnerFence {
  readonly ref: OwnerRef;
  private state: OwnerFenceState = 'active';
  private activationCounter = 1;
  private snapshot: OwnerFenceSnapshot;
  private renderCapture: OwnerCapture;
  private readonly listeners = new Set<() => void>();
  private readonly suspendHooks = new Set<() => void>();
  private readonly cleanups = new Set<() => void>();

  constructor(ref: OwnerRef) {
    this.ref = Object.freeze({ purpose: ref.purpose, tag: ref.tag });
    this.renderCapture = this.mintCapture();
    this.snapshot = Object.freeze({
      state: 'active',
      activation: 1,
      renderCapture: this.renderCapture,
      activeCapture: this.renderCapture,
    });
  }

  private mintCapture(): OwnerCapture {
    return Object.freeze({
      fence: this,
      ref: this.ref,
      activation: this.activationCounter,
    });
  }

  getState(): OwnerFenceState {
    return this.state;
  }

  get activation(): number {
    return this.activationCounter;
  }

  /** Stable snapshot object for useSyncExternalStore (changes only on transition). */
  getSnapshot = (): OwnerFenceSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Capture the current activation. Throws when suspended or retired. */
  capture(): OwnerCapture {
    if (this.state !== 'active') throw new WebOwnerInactive();
    return this.renderCapture;
  }

  /** Throws unless the capture is this fence's exact active activation. */
  assertCurrent(capture: OwnerCapture): void {
    if (
      capture.fence !== this ||
      capture.ref !== this.ref ||
      capture.activation !== this.activationCounter ||
      this.state !== 'active'
    ) {
      throw new WebOwnerInactive();
    }
  }

  isCurrent(capture: OwnerCapture): boolean {
    try {
      this.assertCurrent(capture);
      return true;
    } catch {
      return false;
    }
  }

  /** Invalidate outstanding captures, run abort/close hooks. Idempotent. */
  suspend(): void {
    if (this.state !== 'active') return;
    this.state = 'suspended';
    this.activationCounter += 1;
    this.publish();
    this.runHooks(this.suspendHooks, false);
  }

  /**
   * Re-activate the same fence after authoritative matching revalidation.
   * Never mutates the tag; returns false for retired, not-suspended or non-matching tag.
   */
  resumeSame(tag: string): boolean {
    if (this.state !== 'suspended' || tag !== this.ref.tag) return false;
    this.state = 'active';
    this.activationCounter += 1;
    this.renderCapture = this.mintCapture();
    this.publish();
    return true;
  }

  /** Terminal. Invalidates all captures and runs cleanup exactly once. */
  retire(): void {
    if (this.state === 'retired') return;
    const wasActive = this.state === 'active';
    this.state = 'retired';
    this.activationCounter += 1;
    this.publish();
    if (wasActive) this.runHooks(this.suspendHooks, false);
    this.runHooks(this.cleanups, true);
    this.suspendHooks.clear();
    this.listeners.clear();
  }

  /** Abort read work / close streams on suspend or retire. Returns unregister. */
  onSuspend(hook: () => void): () => void {
    if (this.state !== 'active') {
      hook();
      return () => {};
    }
    this.suspendHooks.add(hook);
    return () => {
      this.suspendHooks.delete(hook);
    };
  }

  /** Runs once on retire (immediately if already retired). Returns unregister. */
  onRetire(cleanup: () => void): () => void {
    if (this.state === 'retired') {
      cleanup();
      return () => {};
    }
    this.cleanups.add(cleanup);
    return () => {
      this.cleanups.delete(cleanup);
    };
  }

  private publish() {
    this.snapshot = Object.freeze({
      state: this.state,
      activation: this.activationCounter,
      renderCapture: this.renderCapture,
      activeCapture: this.state === 'active' ? this.renderCapture : null,
    });
    for (const listener of [...this.listeners]) listener();
  }

  private runHooks(set: Set<() => void>, clear: boolean) {
    const hooks = [...set];
    if (clear) set.clear();
    for (const hook of hooks) {
      try {
        hook();
      } catch {
        // A failing cleanup must not keep other cleanups or invalidation from running.
      }
    }
  }
}

export function createOwnerFence(ref: OwnerRef): OwnerFence {
  return new OwnerFence(ref);
}

export function assertCurrentOwner(capture: OwnerCapture): void {
  capture.fence.assertCurrent(capture);
}

/* ---- QueryClient <-> fence association (explicit, per client, never global) ---- */

const clientFences = new WeakMap<QueryClient, OwnerFence>();

/** Bind a keyed client to its fence at construction. One fence per client, once. */
export function associateClientFence(
  queryClient: QueryClient,
  fence: OwnerFence,
): void {
  const existing = clientFences.get(queryClient);
  if (existing && existing !== fence) {
    throw new Error('QueryClient is already associated with another owner fence');
  }
  clientFences.set(queryClient, fence);
}

export function fenceForClient(queryClient: QueryClient): OwnerFence | undefined {
  return clientFences.get(queryClient);
}

/** Teardown: drop association (the fence is separately retired by its owner). */
export function releaseClientFence(queryClient: QueryClient): void {
  clientFences.delete(queryClient);
}

/**
 * Require the client's associated fence === capture.fence and the capture to be
 * the exact active ref/activation. Throws WebOwnerInactive otherwise.
 */
export function assertClientCapture(
  queryClient: QueryClient,
  capture: OwnerCapture,
): void {
  if (clientFences.get(queryClient) !== capture.fence) {
    throw new WebOwnerInactive('Capture does not belong to this QueryClient');
  }
  capture.fence.assertCurrent(capture);
}

/* ---- React binding (no default owner) ---- */

export const OwnerFenceContext = createContext<OwnerFence | null>(null);

export function useWebOwnerFence(): OwnerFence {
  const fence = useContext(OwnerFenceContext);
  if (!fence) throw new Error('useWebOwner must be used inside a keyed owner provider');
  return fence;
}

export function useWebOwner(): {
  fence: OwnerFence;
  ref: OwnerRef;
  state: OwnerFenceState;
  activation: number;
  /** Stable render-time capture; never allocate or assert against mutable fence state in render. */
  renderCapture: OwnerCapture;
  activeCapture: OwnerCapture | null;
} {
  const fence = useWebOwnerFence();
  const snap = useSyncExternalStore(
    fence.subscribe,
    fence.getSnapshot,
    fence.getSnapshot,
  );
  return {
    fence,
    ref: fence.ref,
    state: snap.state,
    activation: snap.activation,
    renderCapture: snap.renderCapture,
    activeCapture: snap.activeCapture,
  };
}
