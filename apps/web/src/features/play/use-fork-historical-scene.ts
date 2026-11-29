'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { HistoricalScene } from '@offscreen/story-interface/stories';
import {
  assertCurrentOwner,
  useWebOwnerFence,
  type OwnerCapture,
} from '@/src/shared/api/web-owner';
import {
  readSnapshotFromResponse,
  submitStoryJson,
} from '@/src/lib/story-transport';
import { historicalForkStoryId } from './historical-fork-story-id';

export function useForkHistoricalScene({
  sourceStoryId,
  scene,
}: {
  sourceStoryId: string;
  scene: HistoricalScene;
}) {
  const router = useRouter();
  const fence = useWebOwnerFence();
  const [forkStoryId, setForkStoryId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [forked, setForked] = useState(false);

  useEffect(() => {
    let alive = true;
    setForkStoryId(null);
    setForked(false);
    let capture: OwnerCapture;
    try {
      // Captured before the async computation; a stale result is dropped.
      capture = fence.capture();
    } catch {
      return;
    }
    void historicalForkStoryId(sourceStoryId, scene.asOfSequence).then(
      (id) => {
        if (alive && fence.isCurrent(capture)) setForkStoryId(id);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [scene.asOfSequence, sourceStoryId, fence]);

  const fork = useCallback(async () => {
    if (!forkStoryId || pending || forked) return;
    // Captured before the first await; frozen with this fork, never reacquired.
    let capture: OwnerCapture;
    try {
      capture = fence.capture();
    } catch {
      return;
    }
    setPending(true);
    try {
      const response = await submitStoryJson(capture, {
        url: `/stories/${sourceStoryId}/forks/${forkStoryId}`,
        body: {
          expectedRevision: scene.asOfSequence,
          sourcePassageId: scene.current.id,
        },
      });
      assertCurrentOwner(capture);
      if (!response.ok) {
        return;
      }
      await readSnapshotFromResponse(response);
      assertCurrentOwner(capture);
      setForked(true);
      router.push(`/play/${forkStoryId}`);
    } catch {
      // Owner-inactive/transport failures produce no navigation or feedback.
    } finally {
      if (fence.isCurrent(capture)) setPending(false);
    }
  }, [
    forkStoryId,
    forked,
    pending,
    fence,
    router,
    scene.asOfSequence,
    scene.current.id,
    sourceStoryId,
  ]);

  return { fork, pending, forked, forkStoryId, ready: forkStoryId !== null };
}