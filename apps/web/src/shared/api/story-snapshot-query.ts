import { queryOptions } from '@tanstack/react-query';
import type { StorySnapshot } from '@offscreen/story-interface/stories';
import {
  readStorySnapshot,
  StorySnapshotReadError,
} from '@/src/lib/story-transport';
import { queryKeys } from './query-keys';
import { STALE } from './query-defaults';
import {
  pendingStoryRefetchMs,
  storyNeedsPendingRefresh,
} from './story-pending-refresh';
import type { OwnerCapture } from './web-owner';
import { writeStorySnapshot } from './story-snapshot-write';
import {
  assertResourceRead,
  getResourceGate,
  isRecoveryFlightTicket,
  issueResourceRead,
  observeResourceRefusal,
  recordResourceRead,
} from './resource-read-authority';
import { WebOwnerInactive } from './web-owner';
import type { QueryClient } from '@tanstack/react-query';

type StorySnapshotKey = ReturnType<typeof queryKeys.storySnapshot>;

export type PlayStorySnapshotQueryOptionsArgs = {
  /** When true, unresolved status uses 30s safety GET; otherwise 2s fallback. */
  liveStreamHealthy?: boolean;
};

/**
 * Guarded snapshot GET: ticket issued before the actual GET; a returned
 * domain 404 latches refusal; returns only a current, eligible, exact read.
 */
export async function readPlayStorySnapshot(
  client: QueryClient,
  capture: OwnerCapture,
  viewerId: string,
  storyId: string,
  signal?: AbortSignal,
) {
  const ticket = issueResourceRead(
    client,
    { viewerId, storyId, kind: 'snapshot' },
    capture,
    signal,
  );
  const snapshot = await readStorySnapshot(capture, storyId, signal, () => {
    observeResourceRefusal(client, ticket, signal);
  });
  if (!assertResourceRead(client, ticket, signal)) {
    throw new WebOwnerInactive('Snapshot read predates the refusal barrier');
  }
  if (snapshot.id !== storyId) throw new StorySnapshotReadError(0);
  return {
    snapshot,
    ticket,
    requestEpoch: ticket.epoch,
    capture,
    source: 'read' as const,
  };
}

/** Accept a guarded read through W03; record read evidence only after acceptance. */
async function guardedSnapshotQuery(
  client: QueryClient,
  capture: OwnerCapture,
  viewerId: string,
  storyId: string,
  signal: AbortSignal,
) {
  const read = await readPlayStorySnapshot(
    client,
    capture,
    viewerId,
    storyId,
    signal,
  );
  // A latched resource admits only the active recovery flight's own reads.
  if (
    getResourceGate(client, read.ticket.ref).refused &&
    !isRecoveryFlightTicket(client, read.ticket)
  ) {
    throw new WebOwnerInactive('Snapshot resource is refused');
  }
  const accepted = writeStorySnapshot(
    client,
    {
      viewerId,
      storyId,
      capture,
      requestEpoch: read.requestEpoch,
      source: 'read',
    },
    read.snapshot,
  );
  if (accepted) recordResourceRead(client, read.ticket);
  if (
    getResourceGate(client, read.ticket.ref).refused &&
    !(accepted && isRecoveryFlightTicket(client, read.ticket))
  ) {
    throw new WebOwnerInactive('Snapshot resource is refused');
  }
  return (
    client.getQueryData<StorySnapshot>(
      queryKeys.storySnapshot(viewerId, storyId),
    ) ?? read.snapshot
  );
}

/** Shared story snapshot options: same key/schema for SSR hydrate and browser useQuery. */
export function storySnapshotQueryOptions(
  capture: OwnerCapture,
  viewerId: string,
  storyId: string,
) {
  return queryOptions({
    queryKey: queryKeys.storySnapshot(viewerId, storyId),
    queryFn: ({ client, signal }) =>
      guardedSnapshotQuery(client, capture, viewerId, storyId, signal),
    staleTime: STALE.storySnapshotMs,
  });
}

/**
 * Play observer options: SSE-aware pending refetch, hidden-tab pause,
 * and every GET merge through the W03 write gate (never raw setQueryData).
 */
export function playStorySnapshotQueryOptions(
  capture: OwnerCapture,
  viewerId: string,
  storyId: string,
  options: PlayStorySnapshotQueryOptionsArgs = {},
) {
  const liveStreamHealthy = options.liveStreamHealthy === true;
  return queryOptions<StorySnapshot, Error, StorySnapshot, StorySnapshotKey>({
    queryKey: queryKeys.storySnapshot(viewerId, storyId),
    staleTime: STALE.storySnapshotMs,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchIntervalInBackground: false,
    refetchInterval: (query) =>
      storyNeedsPendingRefresh(query.state.data)
        ? pendingStoryRefetchMs(liveStreamHealthy)
        : false,
    queryFn: ({ client, signal }) =>
      guardedSnapshotQuery(client, capture, viewerId, storyId, signal),
  });
}
