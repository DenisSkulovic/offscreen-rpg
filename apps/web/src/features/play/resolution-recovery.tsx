'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { StorySnapshot } from '@offscreen/story-interface/stories';
import {
  readSnapshotFromResponse,
  submitStoryJson,
} from '@/src/lib/story-transport';
import {
  assertAdmission,
  assertResourceGate,
  type PlayAdmission,
} from '@/src/shared/api/resource-read-authority';
import { readPlayStorySnapshot } from '@/src/shared/api/story-snapshot-query';
import {
  allocateStorySnapshotEpoch,
  type SnapshotCompletion,
} from '@/src/shared/api/story-snapshot-write';
import {
  assertCurrentOwner,
  useWebOwnerFence,
  WebOwnerInactive,
} from '@/src/shared/api/web-owner';

/**
 * Recovery custody hoisted above any neutral refusal return. Own synchronous
 * attempt ref (D1); the retry UUID survives a refused or lost completion.
 */
export function useResolutionRecovery({
  viewerId,
  storyId,
  onSnapshot,
  admission,
}: {
  viewerId?: string;
  storyId: string;
  onSnapshot: (completion: SnapshotCompletion) => void;
  /** Exact rendered admission; absent only for the legacy standalone wrapper. */
  admission?: PlayAdmission;
}) {
  const fence = useWebOwnerFence();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const retryId = useRef<string | null>(null);
  const attemptRef = useRef<object | null>(null);
  /** Mounted-controller lifetime generation; null while unmounted. */
  const mountRef = useRef<object | null>(null);
  useEffect(() => {
    const generation = {};
    mountRef.current = generation;
    return () => {
      if (mountRef.current === generation) {
        mountRef.current = null;
      }
      attemptRef.current = null;
      retryId.current = null;
    };
  }, [viewerId, storyId]);

  const act = useCallback(
    async (retry: boolean, canRetry = true) => {
      const mount = mountRef.current;
      if (!mount || attemptRef.current || (retry && !canRetry)) {
        return;
      }
      // Invocation check with this render's admission; an old closure is refused.
      if (admission) {
        try {
          assertAdmission(queryClient, admission);
        } catch {
          return;
        }
      }
      // One capture per explicit action, before the first await; never reacquired.
      let capture;
      try {
        capture = fence.capture();
      } catch {
        return;
      }
      const attempt = {};
      attemptRef.current = attempt;
      const owner = capture;
      const stillMine = () =>
        mountRef.current === mount &&
        attemptRef.current === attempt &&
        fence.isCurrent(owner);
      const originalOpen = () => {
        // Exact incarnation, attempt and owner, then the original resource token.
        if (!stillMine()) throw new WebOwnerInactive('Recovery attempt is stale');
        if (!admission) return;
        if (!admission.root) throw new WebOwnerInactive('Gate closed');
        assertResourceGate(queryClient, admission.root);
      };
      setPending(true);
      setError('');
      try {
        if (retry) {
          retryId.current ??= crypto.randomUUID();
          const requestEpoch = allocateStorySnapshotEpoch(queryClient, owner);
          const response = await submitStoryJson(owner, {
            url: `/stories/${storyId}/retries/${retryId.current}`,
            body: {},
          });
          assertCurrentOwner(owner);
          originalOpen();
          if (!response.ok) {
            throw new Error('Retry unavailable');
          }
          const snapshot = await readSnapshotFromResponse(response);
          assertCurrentOwner(owner);
          originalOpen();
          onSnapshot({
            capture: owner,
            requestEpoch,
            snapshot,
            source: 'mutation',
          });
          retryId.current = null;
        } else {
          const read = await readPlayStorySnapshot(
            queryClient,
            owner,
            viewerId ?? owner.ref.tag,
            storyId,
          );
          assertCurrentOwner(owner);
          originalOpen();
          onSnapshot({
            capture: owner,
            requestEpoch: read.requestEpoch,
            snapshot: read.snapshot,
            source: read.source,
          });
        }
      } catch (caught) {
        // A refused gate shows nothing; the retry id is retained either way.
        if (stillMine() && !(caught instanceof WebOwnerInactive)) {
          setError(
            'Could not confirm the request. Refresh the saved state or retry the same request.',
          );
        }
      } finally {
        // Local re-entrancy lock only; releases only this attempt.
        if (attemptRef.current === attempt) {
          attemptRef.current = null;
          setPending(false);
        }
      }
    },
    [admission, fence, onSnapshot, queryClient, storyId, viewerId],
  );

  return { pending, error, act };
}

/** Query/command-free presentation of the recovery controls. */
export function ResolutionRecoveryContent({
  story,
  recovery,
}: {
  story: StorySnapshot;
  recovery: ReturnType<typeof useResolutionRecovery>;
}) {
  if (!story.resolution) {
    return null;
  }
  const canRetry = !!story.resolution.canRetry && !story.campaign?.actionExecution;
  return (
    <section aria-label="Resolution recovery">
      <button disabled={recovery.pending} onClick={() => void recovery.act(false)}>
        Refresh saved state
      </button>
      {canRetry ? (
        <button
          disabled={recovery.pending}
          onClick={() => void recovery.act(true, canRetry)}
        >
          Retry this intention
        </button>
      ) : null}
      {recovery.error ? <p role="status">{recovery.error}</p> : null}
    </section>
  );
}

/** Standalone wrapper owning its own custody (tests, legacy callers). */
export function ResolutionRecovery({
  story,
  onSnapshot,
  viewerId,
  admission,
}: {
  story: StorySnapshot;
  onSnapshot: (completion: SnapshotCompletion) => void;
  viewerId?: string;
  admission?: PlayAdmission;
}) {
  const recovery = useResolutionRecovery({
    storyId: story.id,
    onSnapshot,
    ...(viewerId ? { viewerId } : {}),
    ...(admission ? { admission } : {}),
  });
  return <ResolutionRecoveryContent story={story} recovery={recovery} />;
}
