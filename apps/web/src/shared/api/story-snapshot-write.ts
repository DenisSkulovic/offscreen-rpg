import type { QueryClient } from '@tanstack/react-query';
import type { StorySnapshot } from '@offscreen/story-interface/stories';
import { queryKeys } from './query-keys';
import { reconcileStorySnapshot } from './story-snapshot-reconcile';
import {
  allocateResourceEpoch,
  appliedEpochMap,
  isIssuedResourceEpoch,
  peekAppliedEpochMap,
  resetResourceCustodyForTests,
  snapshotWriteAllowed,
} from './resource-read-authority';
import {
  assertClientCapture,
  WebOwnerInactive,
  type OwnerCapture,
} from './web-owner';

export type SnapshotCompletion = Readonly<{
  capture: OwnerCapture;
  requestEpoch: number;
  snapshot: StorySnapshot;
  source?: 'read' | 'mutation';
}>;

function epochKey(viewerId: string, storyId: string) {
  return `${viewerId}:${storyId}`;
}

/**
 * Drop applied story epochs for this client. The issue counter and refusal
 * watermarks are kept. Without a client this is a no-op.
 */
export function clearStorySnapshotEpochs(queryClient?: QueryClient) {
  if (queryClient) peekAppliedEpochMap(queryClient)?.clear();
}

export function peekStorySnapshotEpoch(
  queryClient: QueryClient,
  viewerId: string,
  storyId: string,
) {
  return peekAppliedEpochMap(queryClient)?.get(epochKey(viewerId, storyId)) ?? 0;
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
  return allocateResourceEpoch(queryClient, capture);
}

/** Test-only: reset one client's whole read-authority custody. */
export function resetStorySnapshotEpochCounterForTests(queryClient: QueryClient) {
  resetResourceCustodyForTests(queryClient);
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
    source?: 'read' | 'mutation';
  },
  next: StorySnapshot,
): boolean {
  assertClientCapture(queryClient, ctx.capture);
  const { requestEpoch } = ctx;
  if (!isIssuedResourceEpoch(queryClient, requestEpoch)) {
    throw new WebOwnerInactive('Snapshot epoch was not issued by this client');
  }
  if (
    !snapshotWriteAllowed(
      queryClient,
      { viewerId: ctx.viewerId, storyId: ctx.storyId, kind: 'snapshot' },
      requestEpoch,
      ctx.source ?? 'mutation',
    )
  ) {
    return false;
  }
  const applied = appliedEpochMap(queryClient);
  let accepted = false;
  const key = queryKeys.storySnapshot(ctx.viewerId, ctx.storyId);
  const appliedKey = epochKey(ctx.viewerId, ctx.storyId);
  queryClient.setQueryData(key, (prior: StorySnapshot | undefined) => {
    const priorEpoch = applied.get(appliedKey) ?? 0;
    const result = reconcileStorySnapshot({
      viewerId: ctx.viewerId,
      storyId: ctx.storyId,
      prior,
      priorEpoch,
      next,
      nextEpoch: requestEpoch,
    });
    if (result.accepted) {
      applied.set(appliedKey, result.epoch);
      accepted = true;
    }
    return result.snapshot;
  });
  return accepted;
}
