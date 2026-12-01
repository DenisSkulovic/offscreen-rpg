import { useSyncExternalStore } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from './query-keys';
import {
  assertClientCapture,
  fenceForClient,
  WebOwnerInactive,
  type OwnerFence,
  type OwnerCapture,
} from './web-owner';

/* Exact read authority custody (READ-AUTHORITY §A). No narrative/response storage. */

export type ResourceRef =
  | Readonly<{
      viewerId: string;
      storyId: string;
      kind: 'snapshot' | 'history';
    }>
  | Readonly<{
      viewerId: string;
      storyId: string;
      kind: 'checkpoint';
      sequence: number;
    }>;

type RecoveryFlight = { id: number };

type ResourceEntry = {
  /** Highest issued epoch at the latest refusal (0 = never refused). */
  watermark: number;
  /** Restored ticket (0 until explicit committed recovery, PX-02/T04). */
  restored: number;
  /** Last accepted exact read ticket. */
  accepted: number;
  /** Per-key recovery-flight metadata (T04). */
  flight: RecoveryFlight | null;
  /** History page metadata: input cursor and next cursor only. */
  pages: Map<string, { input: unknown; next: unknown }>;
};

type GateSnapshot = Readonly<{
  ref: ResourceRef;
  barrier: number;
  refused: boolean;
}>;

type ClientState = {
  fence: OwnerFence | undefined;
  nextEpoch: number;
  applied: Map<string, number>;
  entries: Map<string, ResourceEntry>;
  listeners: Set<() => void>;
  revision: number;
  gates: Map<string, { revision: number; value: GateSnapshot }>;
};

const clientStates = new WeakMap<QueryClient, ClientState>();

/** Tuple serialization of a ref; never an arbitrary key. */
function refId(ref: ResourceRef): string {
  return JSON.stringify(
    ref.kind === 'checkpoint'
      ? [ref.viewerId, ref.storyId, ref.kind, ref.sequence]
      : [ref.viewerId, ref.storyId, ref.kind],
  );
}

export function resourceKey(ref: ResourceRef) {
  switch (ref.kind) {
    case 'snapshot':
      return queryKeys.storySnapshot(ref.viewerId, ref.storyId);
    case 'history':
      return queryKeys.storyHistory(ref.viewerId, ref.storyId, {});
    case 'checkpoint':
      return queryKeys.storyHistoricalScene(
        ref.viewerId,
        ref.storyId,
        ref.sequence,
      );
  }
}

function ancestors(ref: ResourceRef): ResourceRef[] {
  const { viewerId, storyId } = ref;
  if (ref.kind === 'snapshot') return [];
  if (ref.kind === 'history') return [{ viewerId, storyId, kind: 'snapshot' }];
  return [
    { viewerId, storyId, kind: 'snapshot' },
    { viewerId, storyId, kind: 'history' },
  ];
}

function newEntry(): ResourceEntry {
  return {
    watermark: 0,
    restored: 0,
    accepted: 0,
    flight: null,
    pages: new Map(),
  };
}

function notify(state: ClientState) {
  state.revision += 1;
  for (const listener of [...state.listeners]) listener();
}

/** State is custody of one client + one owner fence; a new owner gets fresh custody. */
function stateFor(queryClient: QueryClient): ClientState {
  const fence = fenceForClient(queryClient);
  let state = clientStates.get(queryClient);
  if (!state) {
    state = {
      fence,
      nextEpoch: 1,
      applied: new Map(),
      entries: new Map(),
      listeners: new Set(),
      revision: 0,
      gates: new Map(),
    };
    clientStates.set(queryClient, state);
  } else if (fence && state.fence !== fence) {
    const retired = state.fence !== undefined;
    state.fence = fence;
    if (retired) {
      // New owner: retire refusal/applied custody, keep the issue counter monotonic.
      state.applied.clear();
      state.entries.clear();
      notify(state);
    }
  }
  return state;
}

function entryOf(
  state: ClientState,
  ref: ResourceRef,
): ResourceEntry | undefined {
  return state.entries.get(refId(ref));
}

function ensureEntry(state: ClientState, ref: ResourceRef): ResourceEntry {
  const id = refId(ref);
  let entry = state.entries.get(id);
  if (!entry) {
    entry = newEntry();
    state.entries.set(id, entry);
  }
  return entry;
}

function selfRefused(state: ClientState, ref: ResourceRef): boolean {
  const e = entryOf(state, ref);
  return !!e && e.watermark > e.restored;
}

function barrierOf(state: ClientState, ref: ResourceRef): number {
  let barrier = entryOf(state, ref)?.watermark ?? 0;
  for (const a of ancestors(ref)) {
    barrier = Math.max(barrier, entryOf(state, a)?.watermark ?? 0);
  }
  return barrier;
}

function refusedOf(state: ClientState, ref: ResourceRef): boolean {
  return (
    selfRefused(state, ref) || ancestors(ref).some((a) => selfRefused(state, a))
  );
}

/* ---- Epoch counter and applied snapshot epochs (moved from story-snapshot-write) ---- */

export function allocateResourceEpoch(
  queryClient: QueryClient,
  capture: OwnerCapture,
): number {
  assertClientCapture(queryClient, capture);
  const state = stateFor(queryClient);
  const epoch = state.nextEpoch;
  state.nextEpoch += 1;
  return epoch;
}

export function isIssuedResourceEpoch(
  queryClient: QueryClient,
  epoch: number,
): boolean {
  const state = stateFor(queryClient);
  return Number.isSafeInteger(epoch) && epoch >= 1 && epoch < state.nextEpoch;
}

export function appliedEpochMap(queryClient: QueryClient): Map<string, number> {
  return stateFor(queryClient).applied;
}

export function peekAppliedEpochMap(
  queryClient: QueryClient,
): Map<string, number> | undefined {
  return clientStates.get(queryClient)?.applied;
}

/** Test-only: remove the client's whole custody entry. */
export function resetResourceCustodyForTests(queryClient: QueryClient) {
  clientStates.delete(queryClient);
}

/* ---- Tickets ---- */

export type ResourceReadTicket = Readonly<{
  capture: OwnerCapture;
  ref: ResourceRef;
  epoch: number;
}>;

export function issueResourceRead(
  queryClient: QueryClient,
  ref: ResourceRef,
  capture: OwnerCapture,
  signal?: AbortSignal,
): ResourceReadTicket {
  if (signal?.aborted) throw new WebOwnerInactive('Read aborted before issue');
  const epoch = allocateResourceEpoch(queryClient, capture);
  return Object.freeze({ capture, ref, epoch });
}

function checkTicket(
  queryClient: QueryClient,
  ticket: ResourceReadTicket,
  signal?: AbortSignal,
) {
  assertClientCapture(queryClient, ticket.capture);
  if (signal?.aborted) throw new WebOwnerInactive('Read aborted');
}

/** True when the read was issued after the effective barrier (may write/restore). */
export function assertResourceRead(
  queryClient: QueryClient,
  ticket: ResourceReadTicket,
  signal?: AbortSignal,
): boolean {
  checkTicket(queryClient, ticket, signal);
  const state = stateFor(queryClient);
  return ticket.epoch > barrierOf(state, ticket.ref);
}

/**
 * Trusted returned guarded 404 only. Latches the exact resource at the highest
 * issued epoch. Returns false (no latch) for an ineligible or superseded read.
 */
export function observeResourceRefusal(
  queryClient: QueryClient,
  ticket: ResourceReadTicket,
  signal?: AbortSignal,
): boolean {
  checkTicket(queryClient, ticket, signal);
  const state = stateFor(queryClient);
  if (ticket.epoch <= barrierOf(state, ticket.ref)) return false;
  const entry = ensureEntry(state, ticket.ref);
  if (ticket.epoch < entry.accepted) return false;
  entry.watermark = state.nextEpoch - 1;
  entry.flight = null;
  notify(state);
  return true;
}

/** Records completion metadata only; callers invoke after parse, identity and acceptance. */
export function recordResourceRead(
  queryClient: QueryClient,
  ticket: ResourceReadTicket,
  page?: Readonly<{ input: unknown; next: unknown }>,
): boolean {
  checkTicket(queryClient, ticket);
  const state = stateFor(queryClient);
  if (ticket.epoch <= barrierOf(state, ticket.ref)) return false;
  const entry = ensureEntry(state, ticket.ref);
  entry.accepted = Math.max(entry.accepted, ticket.epoch);
  if (page)
    entry.pages.set(JSON.stringify(page.input ?? null), {
      input: page.input,
      next: page.next,
    });
  return true;
}

/* ---- Gate (external store) ---- */

export function subscribeResourceGate(
  queryClient: QueryClient,
  listener: () => void,
): () => void {
  const state = stateFor(queryClient);
  state.listeners.add(listener);
  return () => {
    state.listeners.delete(listener);
  };
}

/** Stable per (client, ref, revision) snapshot. */
export function getResourceGate(
  queryClient: QueryClient,
  ref: ResourceRef,
): GateSnapshot {
  const state = stateFor(queryClient);
  const id = refId(ref);
  const cached = state.gates.get(id);
  if (cached && cached.revision === state.revision) return cached.value;
  const value: GateSnapshot = Object.freeze({
    ref,
    barrier: barrierOf(state, ref),
    refused: refusedOf(state, ref),
  });
  state.gates.set(id, { revision: state.revision, value });
  return value;
}

/** A notification alone is not permission; use capture/assert for admission. */
export function useResourceGate(
  queryClient: QueryClient,
  ref: ResourceRef,
): GateSnapshot {
  const get = () => getResourceGate(queryClient, ref);
  return useSyncExternalStore(
    (l) => subscribeResourceGate(queryClient, l),
    get,
    get,
  );
}

export type ResourceGateToken = Readonly<{
  capture: OwnerCapture;
  ref: ResourceRef;
  barrier: number;
}>;

/** Null when the capture is missing/foreign/inactive or the resource is refused. */
export function captureResourceGate(
  queryClient: QueryClient,
  ref: ResourceRef,
  capture: OwnerCapture | null | undefined,
): ResourceGateToken | null {
  if (!capture) return null;
  try {
    assertClientCapture(queryClient, capture);
  } catch {
    return null;
  }
  const state = stateFor(queryClient);
  if (refusedOf(state, ref)) return null;
  return Object.freeze({ capture, ref, barrier: barrierOf(state, ref) });
}

/** Throws unless owner is current, resource open and the barrier is unchanged. */
export function assertResourceGate(
  queryClient: QueryClient,
  token: ResourceGateToken,
): void {
  assertClientCapture(queryClient, token.capture);
  const state = stateFor(queryClient);
  if (
    refusedOf(state, token.ref) ||
    barrierOf(state, token.ref) !== token.barrier
  ) {
    throw new WebOwnerInactive('Resource gate is closed');
  }
}

/** Snapshot barrier decision for writeStorySnapshot. */
export function snapshotWriteAllowed(
  queryClient: QueryClient,
  ref: ResourceRef,
  epoch: number,
  source: 'read' | 'mutation',
): boolean {
  const state = stateFor(queryClient);
  if (epoch <= barrierOf(state, ref)) return false;
  if (source === 'mutation' && refusedOf(state, ref)) return false;
  return true;
}
