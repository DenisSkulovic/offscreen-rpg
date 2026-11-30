'use client';

import { useCallback, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  allocateStorySnapshotEpoch,
  writeStorySnapshot,
  type SnapshotCompletion,
} from '@/src/shared/api/story-snapshot-write';
import {
  assertCurrentOwner,
  useWebOwnerFence,
  type OwnerCapture,
} from '@/src/shared/api/web-owner';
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

const unconfirmedMessage =
  'Could not confirm the control. Retry the same request or reload to check saved progress.';

export function useControlCommand(args: { viewerId: string; storyId: string }) {
  const { viewerId, storyId } = args;
  const queryClient = useQueryClient();
  const fence = useWebOwnerFence();
  const envelope = useRef<FrozenControlEnvelope | null>(null);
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
        },
        completion.snapshot,
      );
    },
    [queryClient, viewerId, storyId],
  );

  /** Every continuation is fenced by the operation's own capture. */
  const isActive = (capture: OwnerCapture) => fence.isCurrent(capture);

  const mutation = useMutation({
    mutationKey: ['viewer', viewerId, 'story', storyId, 'control-command'],
    networkMode: 'always',
    retry: 0,
    mutationFn: async (current: FrozenControlEnvelope) => {
      const { capture } = current;
      const epoch = allocateStorySnapshotEpoch(queryClient, capture);
      const response = await submitStoryJson(capture, {
        url: `/stories/${storyId}/controls/${current.id}`,
        body: current.body,
      });
      assertCurrentOwner(capture);
      return { response, epoch, capture };
    },
    onSuccess: async ({ response, epoch, capture }) => {
      if (!isActive(capture)) {
        return;
      }
      if (response.status === 409) {
        // Domain conflict: own epoch allocated before this GET, same capture.
        const conflictEpoch = allocateStorySnapshotEpoch(queryClient, capture);
        const snapshot = await readStorySnapshot(capture, storyId);
        assertCurrentOwner(capture);
        acceptSnapshot({ capture, requestEpoch: conflictEpoch, snapshot });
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
      acceptSnapshot({ capture, requestEpoch: epoch, snapshot });
      envelope.current = null;
      setHasFrozen(false);
      setRetryVisible(false);
      setError('');
    },
    onError: (_error, current) => {
      // Stale/inactive owner failures (incl. owner-changed 409) produce no effect.
      if (!isActive(current.capture)) {
        return;
      }
      setRetryVisible(true);
      setError(unconfirmedMessage);
    },
  });

  function submit(input: {
    intervalId: string;
    expectedControlRevision: number;
    action: 'pause' | 'resume';
  }) {
    if (mutation.isPending || envelope.current) {
      return;
    }
    // Captured synchronously before any await; frozen with this operation.
    let capture: OwnerCapture;
    try {
      capture = fence.capture();
    } catch {
      return;
    }
    envelope.current = {
      id: crypto.randomUUID(),
      body: input,
      capture,
    };
    setHasFrozen(true);
    setError('');
    setRetryVisible(false);
    mutation.mutate(envelope.current);
  }

  function retryFrozen() {
    if (!envelope.current || mutation.isPending) {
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
      envelope.current = frozen;
    }
    setError('');
    mutation.mutate(frozen);
  }

  return {
    pending: mutation.isPending,
    error,
    canRetrySame: retryVisible && hasFrozen,
    submit,
    retryFrozen,
    acceptSnapshot,
    hasFrozen,
  };
}
