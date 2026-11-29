'use client';

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/src/shared/api/query-keys';
import { openStoryUpdateStream } from '@/src/shared/api/story-update-stream';
import { useWebOwner, type OwnerCapture } from '@/src/shared/api/web-owner';
import { revalidateAndResume } from '@/src/shared/api/web-transport';

/**
 * Play SSE → Query bridge: one EventSource per viewed story.
 * Hints only invalidate the scoped snapshot key; GET remains authoritative.
 */
export function useStoryLiveUpdates(args: {
  viewerId: string;
  storyId: string;
}) {
  const queryClient = useQueryClient();
  const [healthy, setHealthy] = useState(false);
  const { fence, state, activation } = useWebOwner();

  useEffect(() => {
    // A suspended/retired owner has no stream; a resume advances activation
    // and re-runs this effect with a fresh capture.
    if (state !== 'active') {
      return;
    }
    let capture: OwnerCapture;
    try {
      capture = fence.capture();
    } catch {
      return;
    }
    let cancelled = false;
    let pendingInvalidate = false;
    const key = queryKeys.storySnapshot(args.viewerId, args.storyId);

    function invalidateScopedSnapshot() {
      if (cancelled || !fence.isCurrent(capture)) {
        return;
      }
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        pendingInvalidate = true;
        return;
      }
      pendingInvalidate = false;
      void queryClient.invalidateQueries({ queryKey: key });
    }

    function onVisibility() {
      if (cancelled || !fence.isCurrent(capture)) {
        return;
      }
      if (document.visibilityState !== 'visible') {
        return;
      }
      if (pendingInvalidate) {
        pendingInvalidate = false;
        void queryClient.invalidateQueries({ queryKey: key });
      }
    }

    document.addEventListener('visibilitychange', onVisibility);

    let stream: ReturnType<typeof openStoryUpdateStream> | null = null;
    try {
      stream = openStoryUpdateStream({
        capture,
        storyId: args.storyId,
        onOpen: () => {
          if (cancelled) {
            return;
          }
          setHealthy(true);
          invalidateScopedSnapshot();
        },
        onHint: () => {
          invalidateScopedSnapshot();
        },
        onError: () => {
          if (cancelled) {
            return;
          }
          setHealthy(false);
          // Stream already closed itself. Observe the same tag (no-store); the
          // fence resumes with a new activation only on authoritative success,
          // which re-runs this effect and reopens. Denial retires; uncertain
          // stays closed. No tag is logged or sent anywhere but the observation.
          void revalidateAndResume(fence).catch(() => {});
        },
      });
    } catch {
      setHealthy(false);
    }

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      stream?.close();
      setHealthy(false);
    };
  }, [args.viewerId, args.storyId, queryClient, fence, state, activation]);

  return { healthy };
}
