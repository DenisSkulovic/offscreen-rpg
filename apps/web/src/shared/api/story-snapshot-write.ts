import type { QueryClient } from '@tanstack/react-query';
import type { StorySnapshot } from '@offscreen/story-interface/stories';
import { queryKeys } from './query-keys';
import { reconcileStorySnapshot } from './story-snapshot-reconcile';
import {
  assertClientCapture,
  WebOwnerInactive,
  type OwnerCapture,
} from './web-owner';

export type SnapshotCompletion = Readonly<{
  capture: OwnerCapture;
  requestEpoch: number;
  snapshot: StorySnapshot;
}>;

/** Per-client state: monotonic issue counter (never reset on suspend) and applied epochs. */
type ClientEpochState = { nextEpoch: number; applied: Map<string, number> };

const clientStates = new WeakMap<QueryClient, ClientEpochState>();

function stateFor(queryClient: QueryClient): ClientEpochState {
  let state = clientStates.get(queryClient);
  if (!state) {
    state = { nextEpoch: 1, applied: new Map() };
    clientStates.set(queryClient, state);
  }
  return state;
}

function epochKey(viewerId: string, storyId: string) {
  return `${viewerId}:${storyId}`;
}

/**
 * Drop applied story epochs for this client. The issue counter is kept so
 * epochs stay monotonic. Without a client this is a no-op (per-client state
 * dies with its QueryClient).
 */
export function clearStorySnapshotEpochs(queryClient?: QueryClient) {
  if (queryClient) clientStates.get(queryClient)?.applied.clear();
}

export function peekStorySnapshotEpoch(
  queryClient: QueryClient,
  viewerId: string,
  storyId: string,
) {
  return clientStates.get(queryClient)?.applied.get(epochKey(viewerId, storyId)) ?? 0;
}

/**
 * Allocate a monotonic per-client request epoch immediately before the actual
 * GET/PUT dispatch. Requires the client's associated fence and the exact
 * active capture; never allocate at completion.
 */
export function allocateStorySnapshotEpoch(
  queryClient: QueryClient,
  capture: OwnerCapture,
): number {
  assertClientCapture(queryClient, capture);
  const state = stateFor(queryClient);
  const epoch = state.nextEpoch;
  state.nextEpoch += 1;
  return epoch;
}

/** Test-only: reset one client's issue counter and applied epochs. */
export function resetStorySnapshotEpochCounterForTests(queryClient: QueryClient) {
  clientStates.delete(queryClient);
}

/**
 * Sole allowed Query write for Play story snapshots. Callers must not
 * `setQueryData` the snapshot key directly. Refuses (before any cache read or
 * write) a capture that is not the client's exact active owner, or an epoch
 * this client never issued.
 */
export function writeStorySnapshot(
  queryClient: QueryClient,
  ctx: {
    viewerId: string;
    storyId: string;
    capture: OwnerCapture;
    requestEpoch: number;
  },
  next: StorySnapshot,
): void {
  assertClientCapture(queryClient, ctx.capture);
  const state = stateFor(queryClient);
  const { requestEpoch } = ctx;
  if (
    !Number.isSafeInteger(requestEpoch) ||
    requestEpoch < 1 ||
    requestEpoch >= state.nextEpoch
  ) {
    throw new WebOwnerInactive('Snapshot epoch was not issued by this client');
  }
  const key = queryKeys.storySnapshot(ctx.viewerId, ctx.storyId);
  const appliedKey = epochKey(ctx.viewerId, ctx.storyId);
  queryClient.setQueryData(key, (prior: StorySnapshot | undefined) => {
    const priorEpoch = state.applied.get(appliedKey) ?? 0;
    const result = reconcileStorySnapshot({
      viewerId: ctx.viewerId,
      storyId: ctx.storyId,
      prior,
      priorEpoch,
      next,
      nextEpoch: requestEpoch,
    });
    if (result.accepted) {
      state.applied.set(appliedKey, result.epoch);
    }
    return result.snapshot;
  });
}
