'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import type { HistoricalScene } from '@offscreen/story-interface/stories';
import {
  assertAdmission,
  assertResourceGate,
  type PlayAdmission,
  type ResourceGateToken,
} from '@/src/shared/api/resource-read-authority';
import type { CheckpointSelection } from '@/src/shared/api/story-historical-query';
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

/**
 * Renewed Journal handoff: the rendered admission, the exact root/history/
 * checkpoint gate tokens of that render and the current selection capture.
 * Absent handoff is the legacy standalone Chamber (automatic navigation).
 */
export type ForkHandoff = Readonly<{
  mode: 'explicit';
  admission: PlayAdmission;
  history: ResourceGateToken | null;
  checkpoint: ResourceGateToken | null;
  selection: CheckpointSelection;
}>;

export function useForkHistoricalScene({
  sourceStoryId,
  scene,
  handoff,
}: {
  sourceStoryId: string;
  scene: HistoricalScene;
  handoff?: ForkHandoff | undefined;
}) {
  const passageId = scene.current.id;
  const queryClient = useQueryClient();
  const mountedRef = useRef(true);
  const attemptRef = useRef<object | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const router = useRouter();
  const fence = useWebOwnerFence();
  const [forkStoryId, setForkStoryId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [forked, setForked] = useState(false);
  const [openStoryId, setOpenStoryId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setForkStoryId(null);
    setForked(false);
    setOpenStoryId(null);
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
    if (!forkStoryId || pending || forked || attemptRef.current) return;
    const admitFull = () => {
      if (!handoff) return;
      assertAdmission(queryClient, handoff.admission);
      if (!handoff.history || !handoff.checkpoint) {
        throw new Error('Fork gate missing');
      }
      assertResourceGate(queryClient, handoff.history);
      assertResourceGate(queryClient, handoff.checkpoint);
      if (
        !handoff.selection.isCurrent() ||
        handoff.selection.passageId !== passageId
      ) {
        throw new Error('Selection is not current');
      }
    };
    // Synchronous admission and in-flight guard, before any await.
    try {
      admitFull();
    } catch {
      return;
    }
    const attempt = {};
    attemptRef.current = attempt;
    // Captured before the first await; frozen with this fork, never reacquired.
    let capture: OwnerCapture;
    try {
      capture = fence.capture();
    } catch {
      attemptRef.current = null;
      return;
    }
    setPending(true);
    const settleAllowed = () => {
      assertCurrentOwner(capture);
      if (!mountedRef.current || attemptRef.current !== attempt) {
        throw new Error('Fork attempt is stale');
      }
      // After dispatch only the original resource tokens apply, so a hidden
      // Journal may settle; the mode predicate is not consulted.
      if (handoff) {
        if (!handoff.history || !handoff.checkpoint) {
          throw new Error('Fork gate missing');
        }
        assertResourceGate(queryClient, handoff.history);
        assertResourceGate(queryClient, handoff.checkpoint);
      }
    };
    try {
      const response = await submitStoryJson(capture, {
        url: `/stories/${sourceStoryId}/forks/${forkStoryId}`,
        body: {
          expectedRevision: scene.asOfSequence,
          sourcePassageId: passageId,
        },
      });
      settleAllowed();
      if (!response.ok) {
        return;
      }
      const snapshot = await readSnapshotFromResponse(response);
      settleAllowed();
      if (snapshot.id !== forkStoryId) return;
      setForked(true);
      if (handoff) {
        setOpenStoryId(forkStoryId);
      } else {
        router.push(`/play/${forkStoryId}`);
      }
    } catch {
      // Owner-inactive/transport failures produce no navigation or feedback.
    } finally {
      if (attemptRef.current === attempt) attemptRef.current = null;
      if (mountedRef.current && fence.isCurrent(capture)) setPending(false);
    }
  }, [
    forkStoryId,
    forked,
    pending,
    fence,
    handoff,
    queryClient,
    router,
    scene.asOfSequence,
    passageId,
    sourceStoryId,
  ]);

  return {
    fork,
    pending,
    forked,
    forkStoryId,
    openStoryId,
    ready: forkStoryId !== null,
  };
}