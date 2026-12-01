import { storySnapshotSchema } from '@offscreen/story-interface/stories';
import type { StorySnapshot } from '@offscreen/story-interface/stories';
import { reconcileStorySnapshot } from '@/src/shared/api/story-snapshot-reconcile';

import { assertCurrentOwner, WebOwnerInactive, type OwnerCapture } from '@/src/shared/api/web-owner';
import {
  webFetch,
  WebOwnerChanged,
  WebOwnerDenied,
  WebTransportUnavailable,
} from '@/src/shared/api/web-transport';

/**
 * Legacy local-state helper (Chamber). Prefer `writeStorySnapshot` for Query.
 * Still rejects cross-story swaps; does not encode viewer identity.
 */
export function preferNewerSnapshot(
  prior: StorySnapshot | null | undefined,
  next: StorySnapshot,
) {
  const result = reconcileStorySnapshot({
    viewerId: 'local',
    storyId: next.id,
    prior: prior && prior.id === next.id ? prior : undefined,
    priorEpoch: 0,
    next,
    nextEpoch: 1,
  });
  if (prior && prior.id !== next.id) {
    return prior;
  }
  return result.snapshot ?? prior ?? next;
}

/** Browser story GET failure with HTTP/network status for Query retry policy. */
export class StorySnapshotReadError extends Error {
  readonly status: number;

  constructor(status: number) {
    super('Unavailable');
    this.name = 'StorySnapshotReadError';
    this.status = status;
  }
}

export async function readStorySnapshot(
  capture: OwnerCapture,
  storyId: string,
  signal?: AbortSignal,
  /** Trusted returned domain 404 only; invoked synchronously before the read error. */
  onRefusal?: () => void,
) {
  let response: Response;
  try {
    response = await webFetch(
      capture,
      `/stories/${storyId}`,
      signal === undefined ? {} : { signal },
    );
  } catch (error) {
    if (
      error instanceof WebOwnerInactive ||
      error instanceof WebOwnerChanged ||
      error instanceof WebOwnerDenied ||
      signal?.aborted
    ) {
      throw error;
    }
    if (error instanceof WebTransportUnavailable) {
      throw new StorySnapshotReadError(0);
    }
    throw error;
  }
  if (!response.ok) {
    if (response.status === 404) onRefusal?.();
    throw new StorySnapshotReadError(response.status);
  }
  const parsed = storySnapshotSchema.parse(await response.json());
  assertCurrentOwner(capture);
  return parsed;
}

export async function readSnapshotFromResponse(response: Response) {
  return storySnapshotSchema.parse(await response.json());
}

/** `url` is the canonical path suffix under the guarded v1 prefix (e.g. `/stories/:id/start`). */
export async function submitStoryJson(
  capture: OwnerCapture,
  args: {
    url: string;
    body: unknown;
    signal?: AbortSignal;
  },
) {
  return webFetch(capture, args.url, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(args.body),
    ...(args.signal === undefined ? {} : { signal: args.signal }),
  });
}
