'use client';
import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { StorySnapshot } from '@offscreen/story-interface/stories';
import {
  readStorySnapshot,
  readSnapshotFromResponse,
  submitStoryJson,
} from '@/src/lib/story-transport';
import {
  allocateStorySnapshotEpoch,
  type SnapshotCompletion,
} from '@/src/shared/api/story-snapshot-write';
import {
  assertCurrentOwner,
  useWebOwnerFence,
} from '@/src/shared/api/web-owner';

export function ResolutionRecovery({
  story,
  onSnapshot,
}: {
  story: StorySnapshot;
  onSnapshot: (completion: SnapshotCompletion) => void;
}) {
  const fence = useWebOwnerFence();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const retryId = useRef<string | null>(null);
  async function act(retry: boolean) {
    if (pending) {
      return;
    }
    // One capture per explicit action, before the first await; never reacquired.
    let capture;
    try {
      capture = fence.capture();
    } catch {
      return;
    }
    setPending(true);
    setError('');
    try {
      if (retry) {
        retryId.current ??= crypto.randomUUID();
        const requestEpoch = allocateStorySnapshotEpoch(queryClient, capture);
        const response = await submitStoryJson(capture, {
          url: `/stories/${story.id}/retries/${retryId.current}`,
          body: {},
        });
        assertCurrentOwner(capture);
        if (!response.ok) {
          throw new Error('Retry unavailable');
        }
        const snapshot = await readSnapshotFromResponse(response);
        assertCurrentOwner(capture);
        onSnapshot({ capture, requestEpoch, snapshot });
        retryId.current = null;
      } else {
        const requestEpoch = allocateStorySnapshotEpoch(queryClient, capture);
        const snapshot = await readStorySnapshot(capture, story.id);
        assertCurrentOwner(capture);
        onSnapshot({ capture, requestEpoch, snapshot });
      }
    } catch {
      if (fence.isCurrent(capture)) {
        setError(
          'Could not confirm the request. Refresh the saved state or retry the same request.',
        );
      }
    } finally {
      // Local re-entrancy lock only; releasing it is not a cache/storage/feedback effect.
      setPending(false);
    }
  }
  if (!story.resolution) {
    return null;
  }
  return (
    <section aria-label="Resolution recovery">
      <button disabled={pending} onClick={() => void act(false)}>
        Refresh saved state
      </button>
      {story.resolution.canRetry && !story.campaign?.actionExecution ? (
        <button disabled={pending} onClick={() => void act(true)}>
          Retry this intention
        </button>
      ) : null}
      {error ? <p role="status">{error}</p> : null}
    </section>
  );
}
