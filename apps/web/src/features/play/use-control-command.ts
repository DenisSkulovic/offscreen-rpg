'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  allocateStorySnapshotEpoch,
  writeStorySnapshot,
  type SnapshotCompletion,
} from '@/src/shared/api/story-snapshot-write';
import {
  assertCurrentOwner,
  useWebOwnerFence,
  WebOwnerInactive,
  type OwnerCapture,
} from '@/src/shared/api/web-owner';
import {
  assertAdmission,
  assertResourceGate,
  type PlayAdmission,
} from '@/src/shared/api/resource-read-authority';
import { readPlayStorySnapshot } from '@/src/shared/api/story-snapshot-query';
import {
  readSnapshotFromResponse,
  readStorySnapshot,
  submitStoryJson,
} from '@/src/lib/story-transport';

type FrozenControlEnvelope = {
  id: string;
  body: {
    intervalId: string;
    expectedControlRevision: number;
    action: 'pause' | 'resume';
  };
  /** In-memory capture frozen with the operation (never persisted). */
  capture: OwnerCapture;
};

/** One live attempt: the frozen operation plus the exact admission it started under. */
type Attempt = {
  envelope: FrozenControlEnvelope;
  admission: PlayAdmission | undefined;
  /** Mount generation that created the attempt; cleanup invalidates it. */
  mount: object;
};

const unconfirmedMessage =
  'Could not confirm the control. Retry the same request or reload to check saved progress.';

export function useControlCommand(args: {
  viewerId: string;
  storyId: string;
  /** Exact rendered admission; absent only for legacy standalone owners. */
  admission?: PlayAdmission;
}) {
  const { viewerId, storyId, admission } = args;
  const queryClient = useQueryClient();
  const fence = useWebOwnerFence();
  const envelope = useRef<FrozenControlEnvelope | null>(null);
  /** Synchronous exclusion authority held through every async continuation. */
  const attemptRef = useRef<Attempt | null>(null);
  /** Mounted-controller lifetime generation; null while unmounted. */
  const mountRef = useRef<object | null>(null);
  useEffect(() => {
    const generation = {};
    mountRef.current = generation;
    return () => {
      if (mountRef.current === generation) {
        mountRef.current = null;
      }
      // Local custody ends with the incarnation; no later completion may act.
      attemptRef.current = null;
      envelope.current = null;
    };
  }, [viewerId, storyId]);
  const [error, setError] = useState('');
  const [retryVisible, setRetryVisible] = useState(false);
  const [hasFrozen, setHasFrozen] = useState(false);

  /** Same-capture write with an already-issued epoch; refuses a stale capture. */
  const acceptSnapshot = useCallback(
    (completion: SnapshotCompletion) => {
      writeStorySnapshot(
        queryClient,
        {
          viewerId,
          storyId,
          capture: completion.capture,
          requestEpoch: completion.requestEpoch,
          ...(completion.source ? { source: completion.source } : {}),
        },
        completion.snapshot,
      );
    },
    [queryClient, viewerId, storyId],
  );

  /** Every continuation is fenced by the operation's own capture and attempt. */
  const mine = (attempt: Attempt) =>
    mountRef.current === attempt.mount &&
    attemptRef.current === attempt &&
    envelope.current === attempt.envelope &&
    fence.isCurrent(attempt.envelope.capture);
  const admitted = (gate: PlayAdmission | undefined) => {
    if (!gate) return true;
    try {
      assertAdmission(queryClient, gate);
      return true;
    } catch {
      return false;
    }
  };
  const originalOpen = (gate: PlayAdmission | undefined) => {
    if (!gate) return true;
    if (!gate.root) return false;
    try {
      assertResourceGate(queryClient, gate.root);
      return true;
    } catch {
      return false;
    }
  };

  const { mutateAsync, isPending } = useMutation({
    mutationKey: ['viewer', viewerId, 'story', storyId, 'control-command'],
    networkMode: 'always',
    retry: 0,
    mutationFn: async (attempt: Attempt) => {
      const { capture } = attempt.envelope;
      // Immediately before the actual guarded transport.
      if (!mine(attempt) || !admitted(attempt.admission)) {
        throw new WebOwnerInactive('Control admission is closed');
      }
      const epoch = allocateStorySnapshotEpoch(queryClient, capture);
      const response = await submitStoryJson(capture, {
        url: `/stories/${storyId}/controls/${attempt.envelope.id}`,
        body: attempt.envelope.body,
      });
      assertCurrentOwner(capture);
      return { response, epoch, attempt };
    },
    onSuccess: async ({ response, epoch, attempt }) => {
      const { capture } = attempt.envelope;
      if (!mine(attempt)) {
        return;
      }
      if (!originalOpen(attempt.admission)) {
        // Refused completion: keep the frozen operation, no write, clear or feedback.
        setRetryVisible(true);
        return;
      }
      if (response.status === 409) {
        let completion: SnapshotCompletion;
        if (attempt.admission) {
          const read = await readPlayStorySnapshot(
            queryClient,
            capture,
            viewerId,
            storyId,
          );
          completion = {
            capture,
            requestEpoch: read.requestEpoch,
            snapshot: read.snapshot,
            source: read.source,
          };
        } else {
          const conflictEpoch = allocateStorySnapshotEpoch(queryClient, capture);
          const snapshot = await readStorySnapshot(capture, storyId);
          completion = { capture, requestEpoch: conflictEpoch, snapshot };
        }
        assertCurrentOwner(capture);
        if (!mine(attempt) || !originalOpen(attempt.admission)) {
          setRetryVisible(true);
          return;
        }
        acceptSnapshot(completion);
        envelope.current = null;
        setHasFrozen(false);
        setRetryVisible(false);
        setError(
          'The wait changed or is already due. The current saved situation is shown.',
        );
        return;
      }
      if (!response.ok) {
        setRetryVisible(true);
        setError(unconfirmedMessage);
        return;
      }
      const snapshot = await readSnapshotFromResponse(response);
      assertCurrentOwner(capture);
      if (!mine(attempt) || !originalOpen(attempt.admission)) {
        setRetryVisible(true);
        return;
      }
      acceptSnapshot({ capture, requestEpoch: epoch, snapshot });
      envelope.current = null;
      setHasFrozen(false);
      setRetryVisible(false);
      setError('');
    },
    onError: (_error, attempt) => {
      // Stale/inactive owner failures (incl. owner-changed 409) produce no effect.
      if (!mine(attempt)) {
        return;
      }
      setRetryVisible(true);
      if (originalOpen(attempt.admission) && admitted(attempt.admission)) {
        setError(unconfirmedMessage);
      }
    },
  });

  function dispatch(attempt: Attempt) {
    attemptRef.current = attempt;
    envelope.current = attempt.envelope;
    setError('');
    setRetryVisible(false);
    void mutateAsync(attempt)
      .catch(() => {})
      .finally(() => {
        if (attemptRef.current === attempt) {
          attemptRef.current = null;
        }
      });
  }

  function submit(input: {
    intervalId: string;
    expectedControlRevision: number;
    action: 'pause' | 'resume';
  }) {
    const mount = mountRef.current;
    if (!mount || attemptRef.current || envelope.current) {
      return;
    }
    if (!admitted(admission)) {
      return;
    }
    // Captured synchronously before any await; frozen with this operation.
    let capture: OwnerCapture;
    try {
      capture = fence.capture();
    } catch {
      return;
    }
    setHasFrozen(true);
    dispatch({
      envelope: { id: crypto.randomUUID(), body: input, capture },
      admission,
      mount,
    });
  }

  function retryFrozen() {
    const mount = mountRef.current;
    if (!mount || !envelope.current || attemptRef.current) {
      return;
    }
    // Deliberate retry under this render's admission; a stale closure is refused.
    if (!admitted(admission)) {
      return;
    }
    // Explicit user retry of the same frozen operation: keep its capture while
    // current, otherwise bind this attempt to the explicit current owner.
    let frozen = envelope.current;
    if (!fence.isCurrent(frozen.capture)) {
      try {
        frozen = { ...frozen, capture: fence.capture() };
      } catch {
        return;
      }
    }
    dispatch({ envelope: frozen, admission, mount });
  }

  return {
    pending: isPending,
    error,
    canRetrySame: retryVisible && hasFrozen,
    submit,
    retryFrozen,
    acceptSnapshot,
    hasFrozen,
  };
}
