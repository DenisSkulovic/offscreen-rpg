'use client';

import { useCallback, useEffect, useReducer, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { StorySnapshot } from '@offscreen/story-interface/stories';
import { respondToStorySchema } from '@offscreen/story-interface/stories';
import { digestResolutionRequest } from '@/src/shared/api/canonical-digest';
import {
  clearResolutionEnvelope,
  loadResolutionEnvelope,
  saveResolutionEnvelope,
  type FrozenResolutionEnvelope,
} from '@/src/shared/api/resolution-intent-store';
import { readResolutionReceipt } from '@/src/shared/api/resolution-receipt-client';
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
import {
  intentEnvelope,
  playResolutionIntentReducer,
  type PlayResolutionIntent,
} from './play-command-intent';

/** Canonical guarded-v1 suffix of a frozen endpoint (legacy persisted `/api` prefix tolerated). */
function endpointSuffix(endpoint: string) {
  return endpoint.replace(/^\/api(?=\/stories\/)/, '');
}

type Attempt = { envelope: FrozenResolutionEnvelope; capture: OwnerCapture };

const awaitingAckMessage =
  'Could not confirm this choice. Retry the same request or reload to check saved progress.';
const conflictMessage =
  'The situation changed. The latest saved scene is shown.';
const blockedMessage =
  'This choice was not confirmed on the server. Do not start a new intention; retry the same frozen request only if you still intend it.';
const digestMismatchMessage =
  'A saved recovery request no longer matches the server receipt. Refresh the scene before choosing again.';

export function useResolutionCommand(args: {
  viewerId: string;
  storyId: string;
}) {
  const { viewerId, storyId } = args;
  const queryClient = useQueryClient();
  const fence = useWebOwnerFence();
  const [intent, dispatch] = useReducer(playResolutionIntentReducer, {
    status: 'idle',
  } satisfies PlayResolutionIntent);
  const recoveryStarted = useRef(false);
  /** Mirrors intent for sync guards across awaits (digest / recovery races). */
  const intentRef = useRef(intent);
  /** Held from first click until intent returns to idle — closes pre-digest double-submit window. */
  const captureLockRef = useRef(false);
  /** In-memory capture frozen with the current operation (never persisted). */
  const captureRef = useRef<OwnerCapture | null>(null);

  useEffect(() => {
    intentRef.current = intent;
    if (intent.status === 'idle') {
      captureLockRef.current = false;
    }
  }, [intent]);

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

  /** Every callback/catch/finally continuation is fenced by the operation's own capture. */
  const isActive = useCallback(
    (capture: OwnerCapture) => fence.isCurrent(capture),
    [fence],
  );

  const mutation = useMutation({
    mutationKey: ['viewer', viewerId, 'story', storyId, 'resolution-command'],
    networkMode: 'always',
    retry: 0,
    mutationFn: async ({ envelope, capture }: Attempt) => {
      const epoch = allocateStorySnapshotEpoch(queryClient, capture);
      const response = await submitStoryJson(capture, {
        url: endpointSuffix(envelope.endpoint),
        body: envelope.body,
      });
      assertCurrentOwner(capture);
      return { response, envelope, epoch, capture };
    },
    onSuccess: async ({ response, envelope, epoch, capture }) => {
      if (!isActive(capture)) {
        return;
      }
      if (response.status === 409) {
        // Domain conflict: own epoch, allocated before this GET, same capture.
        const conflictEpoch = allocateStorySnapshotEpoch(queryClient, capture);
        const snapshot = await readStorySnapshot(capture, storyId);
        assertCurrentOwner(capture);
        acceptSnapshot({ capture, requestEpoch: conflictEpoch, snapshot });
        clearResolutionEnvelope(capture, envelope);
        dispatch({
          type: 'conflict',
          envelope,
          message: conflictMessage,
        });
        return;
      }
      if (response.status === 401) {
        clearResolutionEnvelope(capture, envelope);
        dispatch({
          type: 'failed',
          envelope,
          message: 'Sign in again before retrying this choice.',
        });
        return;
      }
      if (response.status === 400 || response.status === 422) {
        clearResolutionEnvelope(capture, envelope);
        dispatch({
          type: 'failed',
          envelope,
          message: 'This choice is not valid for the current scene.',
        });
        return;
      }
      if (response.status === 429) {
        dispatch({
          type: 'awaiting_ack',
          envelope,
          message:
            'Too many requests. Wait, then retry the same frozen choice.',
        });
        return;
      }
      if (!response.ok) {
        dispatch({
          type: 'awaiting_ack',
          envelope,
          message: awaitingAckMessage,
        });
        return;
      }
      const snapshot = await readSnapshotFromResponse(response);
      assertCurrentOwner(capture);
      acceptSnapshot({ capture, requestEpoch: epoch, snapshot });
      dispatch({ type: 'admitted', envelope });
    },
    onError: (_error, { envelope, capture }) => {
      // Stale/inactive owner failures never produce feedback or state.
      if (!isActive(capture)) {
        return;
      }
      dispatch({
        type: 'awaiting_ack',
        envelope,
        message: awaitingAckMessage,
      });
    },
  });

  useEffect(() => {
    if (recoveryStarted.current) {
      return;
    }
    recoveryStarted.current = true;
    let capture: OwnerCapture;
    try {
      // Captured before any storage read or await; frozen with the recovered operation.
      capture = fence.capture();
    } catch {
      return;
    }
    let stored: FrozenResolutionEnvelope | null;
    try {
      stored = loadResolutionEnvelope(capture, viewerId, storyId);
    } catch {
      return;
    }
    if (!stored) {
      return;
    }
    const recovered = stored;
    captureRef.current = capture;
    let cancelled = false;
    const live = () => !cancelled && isActive(capture);
    void (async () => {
      try {
        // Receipt is not a snapshot write; only the snapshot GET gets an epoch.
        const epoch = allocateStorySnapshotEpoch(queryClient, capture);
        const [receiptRead, snapshot] = await Promise.all([
          readResolutionReceipt(capture, storyId, recovered.operationId),
          readStorySnapshot(capture, storyId),
        ]);
        if (!live()) {
          return;
        }
        acceptSnapshot({ capture, requestEpoch: epoch, snapshot });
        if (receiptRead.kind === 'unauthorized') {
          clearResolutionEnvelope(capture, recovered);
          dispatch({ type: 'reset' });
          return;
        }
        if (receiptRead.kind === 'not_found') {
          dispatch({
            type: 'blocked',
            envelope: recovered,
            message: blockedMessage,
          });
          return;
        }
        if (receiptRead.kind === 'transient') {
          dispatch({
            type: 'awaiting_ack',
            envelope: recovered,
            message: awaitingAckMessage,
          });
          return;
        }
        if (receiptRead.receipt.requestDigest !== recovered.requestDigest) {
          clearResolutionEnvelope(capture, recovered);
          dispatch({
            type: 'failed',
            envelope: recovered,
            message: digestMismatchMessage,
          });
          return;
        }
        if (receiptRead.receipt.state === 'settled') {
          clearResolutionEnvelope(capture, recovered);
          dispatch({ type: 'reset' });
          return;
        }
        if (
          receiptRead.receipt.state === 'failed' ||
          receiptRead.receipt.state === 'uncertain'
        ) {
          dispatch({
            type: 'awaiting_ack',
            envelope: recovered,
            message: awaitingAckMessage,
          });
          return;
        }
        dispatch({ type: 'admitted', envelope: recovered });
      } catch {
        if (live()) {
          dispatch({
            type: 'awaiting_ack',
            envelope: recovered,
            message: awaitingAckMessage,
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [viewerId, storyId, queryClient, acceptSnapshot, fence, isActive]);

  async function submitChoice(input: {
    expectedRevision: number;
    interactionId: string;
    optionId: string;
  }) {
    if (
      mutation.isPending ||
      intentEnvelope(intentRef.current) ||
      captureLockRef.current
    ) {
      return;
    }
    // Reserve synchronously before any await so a second click cannot allocate another UUID.
    captureLockRef.current = true;
    let capture: OwnerCapture;
    try {
      // Capture before digest/first await; frozen with this operation, never reacquired.
      capture = fence.capture();
    } catch {
      captureLockRef.current = false;
      return;
    }
    try {
      const body = respondToStorySchema.parse({
        expectedRevision: input.expectedRevision,
        submission: {
          interactionId: input.interactionId,
          answer: { kind: 'choice.v1', optionId: input.optionId },
        },
      });
      const operationId = crypto.randomUUID();
      const requestDigest = await digestResolutionRequest(body);
      // Stale activation/relogin: no pointer, dispatch or mutation from this closure.
      assertCurrentOwner(capture);
      if (intentEnvelope(intentRef.current)) {
        captureLockRef.current = false;
        return;
      }
      const envelope: FrozenResolutionEnvelope = {
        version: 1,
        kind: 'resolution',
        viewerId,
        storyId,
        operationId,
        endpoint: `/api/stories/${storyId}/resolutions/${operationId}`,
        body,
        requestDigest,
        createdAt: Date.now(),
      };
      saveResolutionEnvelope(capture, envelope);
      captureRef.current = capture;
      const submitting = { status: 'submitting' as const, envelope };
      intentRef.current = submitting;
      dispatch({ type: 'begin', envelope });
      mutation.mutate({ envelope, capture });
    } catch {
      captureLockRef.current = false;
    }
  }

  function retryFrozen() {
    const envelope = intentEnvelope(intent);
    if (!envelope || mutation.isPending) {
      return;
    }
    if (
      intent.status !== 'awaiting_ack' &&
      intent.status !== 'blocked' &&
      intent.status !== 'admitted'
    ) {
      return;
    }
    // Admitted means Nest already has the operation — only retry when ACK was lost.
    if (intent.status === 'admitted') {
      return;
    }
    // Explicit user retry of the same frozen operation: keep its capture while
    // current, otherwise bind this attempt to the explicit current owner.
    let capture = captureRef.current;
    if (!capture || !fence.isCurrent(capture)) {
      try {
        capture = fence.capture();
      } catch {
        return;
      }
      captureRef.current = capture;
    }
    dispatch({ type: 'begin', envelope });
    mutation.mutate({ envelope, capture });
  }

  const clearAfterSettlement = useCallback(() => {
    const capture = captureRef.current;
    const current = intentRef.current;
    const frozen = intentEnvelope(current);
    if (!capture || !frozen || !fence.isCurrent(capture)) {
      return;
    }
    clearResolutionEnvelope(capture, frozen);
    dispatch({ type: 'reset' });
  }, [fence]);

  const envelope = intentEnvelope(intent);
  const pending = mutation.isPending || intent.status === 'submitting';
  const error =
    intent.status === 'awaiting_ack' ||
    intent.status === 'conflict' ||
    intent.status === 'blocked' ||
    intent.status === 'failed'
      ? intent.message
      : '';
  const canRetrySame =
    !!envelope &&
    (intent.status === 'awaiting_ack' || intent.status === 'blocked');

  return {
    intentStatus: intent.status,
    envelope,
    pending,
    error,
    canRetrySame,
    submitChoice,
    retryFrozen,
    clearAfterSettlement,
    acceptSnapshot,
  };
}
