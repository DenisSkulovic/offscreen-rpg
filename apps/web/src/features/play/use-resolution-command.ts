'use client';

import { useCallback, useEffect, useReducer, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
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
  WebOwnerInactive,
  type OwnerCapture,
} from '@/src/shared/api/web-owner';
import {
  readSnapshotFromResponse,
  submitStoryJson,
} from '@/src/lib/story-transport';
import { readPlayStorySnapshot } from '@/src/shared/api/story-snapshot-query';
import {
  assertAdmission,
  assertResourceGate,
  type PlayAdmission,
} from '@/src/shared/api/resource-read-authority';
import {
  intentEnvelope,
  playResolutionIntentReducer,
  type PlayResolutionIntent,
  type PlayResolutionIntentAction,
} from './play-command-intent';

/** Canonical guarded-v1 suffix of a frozen endpoint (legacy persisted `/api` prefix tolerated). */
function endpointSuffix(endpoint: string) {
  return endpoint.replace(/^\/api(?=\/stories\/)/, '');
}

/** Exact rendered gate and capture travel with the attempt; a later render never rebinds them. */
type Attempt = {
  id: object;
  envelope: FrozenResolutionEnvelope;
  capture: OwnerCapture;
  admission: PlayAdmission | undefined;
};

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
  /** Exact rendered admission. Absent only for legacy standalone owners; real Play must pass it. */
  admission?: PlayAdmission;
}) {
  const { viewerId, storyId, admission } = args;
  const queryClient = useQueryClient();
  const fence = useWebOwnerFence();
  const [intent, dispatch] = useReducer(playResolutionIntentReducer, {
    status: 'idle',
  } satisfies PlayResolutionIntent);
  const recoveryStarted = useRef(false);
  /** Mirrors intent synchronously at each dispatch (digest / recovery races). */
  const intentRef = useRef<PlayResolutionIntent>(intent);
  /** Sole exclusion authority: one object per submit, retry or receipt check (D1). */
  const attemptRef = useRef<object | null>(null);
  /** In-memory capture frozen with the current operation (never persisted). */
  const captureRef = useRef<OwnerCapture | null>(null);
  /** Operations whose receipt disagreed with the frozen envelope; no resend until matched. */
  const mismatchRef = useRef<Set<string>>(new Set());
  /** (operationId, viewVersion, barrier) already handed to a receipt check. */
  const consumedChecksRef = useRef<Set<string>>(new Set());

  const send = useCallback((action: PlayResolutionIntentAction) => {
    intentRef.current = playResolutionIntentReducer(intentRef.current, action);
    dispatch(action);
  }, []);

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

  const isActive = useCallback(
    (capture: OwnerCapture) => fence.isCurrent(capture),
    [fence],
  );

  /** Invocation/dispatch check: root gate, owner and current mode. */
  const admitted = useCallback(
    (gate: PlayAdmission | undefined) => {
      if (!gate) return true;
      try {
        assertAdmission(queryClient, gate);
        return true;
      } catch {
        return false;
      }
    },
    [queryClient],
  );

  /** Completion check: original resource token only, so a hidden Now can still settle. */
  const originalOpen = useCallback(
    (gate: PlayAdmission | undefined) => {
      if (!gate) return true;
      if (!gate.root) return false;
      try {
        assertResourceGate(queryClient, gate.root);
        return true;
      } catch {
        return false;
      }
    },
    [queryClient],
  );

  const matches = useCallback(
    (attempt: Attempt) =>
      attemptRef.current === attempt.id &&
      isActive(attempt.capture) &&
      intentEnvelope(intentRef.current)?.operationId ===
        attempt.envelope.operationId,
    [isActive],
  );

  const { mutateAsync, isPending: mutationPending } = useMutation({
    mutationKey: ['viewer', viewerId, 'story', storyId, 'resolution-command'],
    networkMode: 'always',
    retry: 0,
    mutationFn: async (attempt: Attempt) => {
      const { envelope, capture } = attempt;
      // Immediately before the actual guarded transport (mode included).
      if (!admitted(attempt.admission)) {
        throw new WebOwnerInactive('Resolution admission is closed');
      }
      const epoch = allocateStorySnapshotEpoch(queryClient, capture);
      const response = await submitStoryJson(capture, {
        url: endpointSuffix(envelope.endpoint),
        body: envelope.body,
      });
      assertCurrentOwner(capture);
      return { response, attempt, epoch };
    },
    onSuccess: async ({ response, attempt, epoch }) => {
      const { envelope, capture } = attempt;
      if (!matches(attempt)) {
        return;
      }
      if (!originalOpen(attempt.admission)) {
        // Refused completion: retain the frozen operation, no write, clear or feedback.
        send({ type: 'awaiting_ack', envelope, message: awaitingAckMessage });
        return;
      }
      if (response.status === 409) {
        // Exact guarded reader; keeps source marker and its own epoch.
        const read = await readPlayStorySnapshot(
          queryClient,
          capture,
          viewerId,
          storyId,
        );
        if (!matches(attempt) || !originalOpen(attempt.admission)) {
          send({ type: 'awaiting_ack', envelope, message: awaitingAckMessage });
          return;
        }
        acceptSnapshot({
          capture,
          requestEpoch: read.requestEpoch,
          snapshot: read.snapshot,
          source: read.source,
        });
        clearResolutionEnvelope(capture, envelope);
        send({ type: 'conflict', envelope, message: conflictMessage });
        return;
      }
      if (response.status === 401) {
        clearResolutionEnvelope(capture, envelope);
        send({
          type: 'failed',
          envelope,
          message: 'Sign in again before retrying this choice.',
        });
        return;
      }
      if (response.status === 400 || response.status === 422) {
        clearResolutionEnvelope(capture, envelope);
        send({
          type: 'failed',
          envelope,
          message: 'This choice is not valid for the current scene.',
        });
        return;
      }
      if (response.status === 429) {
        send({
          type: 'awaiting_ack',
          envelope,
          message:
            'Too many requests. Wait, then retry the same frozen choice.',
        });
        return;
      }
      if (!response.ok) {
        send({ type: 'awaiting_ack', envelope, message: awaitingAckMessage });
        return;
      }
      const snapshot = await readSnapshotFromResponse(response);
      assertCurrentOwner(capture);
      if (!matches(attempt) || !originalOpen(attempt.admission)) {
        send({ type: 'awaiting_ack', envelope, message: awaitingAckMessage });
        return;
      }
      acceptSnapshot({ capture, requestEpoch: epoch, snapshot });
      send({ type: 'admitted', envelope });
    },
    onError: (_error, attempt) => {
      // Stale/inactive owner or superseded attempt failures never produce state.
      if (!matches(attempt)) {
        return;
      }
      send({
        type: 'awaiting_ack',
        envelope: attempt.envelope,
        message: awaitingAckMessage,
      });
    },
  });

  /** One awaited wrapper owns every continuation; releases only its own lock. */
  const dispatchAttempt = useCallback(
    async (attempt: Attempt) => {
      try {
        await mutateAsync(attempt);
      } catch {
        // onError already custodied the frozen operation.
      } finally {
        if (attemptRef.current === attempt.id) {
          attemptRef.current = null;
        }
      }
    },
    [mutateAsync],
  );

  /**
   * Receipt (+ optional guarded snapshot) check for a frozen envelope. Reads are
   * independent; only a validated settled receipt for the exact envelope clears it.
   * Caller must hold `lock` as attemptRef.
   */
  const runReceiptCheck = useCallback(
    async (
      lock: object,
      recovered: FrozenResolutionEnvelope,
      capture: OwnerCapture,
      withSnapshot: boolean,
      isLive: () => boolean,
    ) => {
      const live = () =>
        isLive() &&
        isActive(capture) &&
        intentEnvelope(intentRef.current)?.operationId ===
          recovered.operationId;
      try {
        const [receiptResult, snapshotResult] = await Promise.allSettled([
          readResolutionReceipt(capture, storyId, recovered.operationId),
          withSnapshot
            ? readPlayStorySnapshot(queryClient, capture, viewerId, storyId)
            : Promise.resolve(null),
        ]);
        if (!live()) {
          return;
        }
        if (snapshotResult.status === 'fulfilled' && snapshotResult.value) {
          const read = snapshotResult.value;
          try {
            acceptSnapshot({
              capture,
              requestEpoch: read.requestEpoch,
              snapshot: read.snapshot,
              source: read.source,
            });
          } catch {
            // Refused/stale snapshot never settles or clears anything.
          }
        }
        if (receiptResult.status === 'rejected') {
          send({
            type: 'awaiting_ack',
            envelope: recovered,
            message: awaitingAckMessage,
          });
          return;
        }
        const read = receiptResult.value;
        if (read.kind === 'not_found') {
          send({ type: 'blocked', envelope: recovered, message: blockedMessage });
          return;
        }
        if (read.kind === 'unauthorized' || read.kind === 'transient') {
          send({
            type: 'awaiting_ack',
            envelope: recovered,
            message: awaitingAckMessage,
          });
          return;
        }
        const receipt = read.receipt;
        if (
          receipt.storyId !== storyId ||
          receipt.operationId !== recovered.operationId ||
          receipt.requestDigest !== recovered.requestDigest
        ) {
          mismatchRef.current.add(recovered.operationId);
          send({
            type: 'blocked',
            envelope: recovered,
            message: digestMismatchMessage,
          });
          return;
        }
        mismatchRef.current.delete(recovered.operationId);
        if (receipt.state === 'settled') {
          // Operation custody only: no snapshot write, copy, navigation or gate restore.
          clearResolutionEnvelope(capture, recovered);
          send({ type: 'reset' });
          return;
        }
        if (receipt.state === 'failed' || receipt.state === 'uncertain') {
          send({
            type: 'awaiting_ack',
            envelope: recovered,
            message: awaitingAckMessage,
          });
          return;
        }
        send({ type: 'admitted', envelope: recovered });
      } catch {
        if (live()) {
          send({
            type: 'awaiting_ack',
            envelope: recovered,
            message: awaitingAckMessage,
          });
        }
      } finally {
        if (attemptRef.current === lock) {
          attemptRef.current = null;
        }
      }
    },
    [queryClient, viewerId, storyId, isActive, acceptSnapshot, send],
  );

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
    captureRef.current = capture;
    const lock = {};
    attemptRef.current = lock;
    send({ type: 'begin', envelope: stored });
    let cancelled = false;
    void runReceiptCheck(lock, stored, capture, true, () => !cancelled);
    return () => {
      cancelled = true;
    };
  }, [viewerId, storyId, fence, send, runReceiptCheck]);

  /**
   * Read-only receipt Check for an admitted/ambiguous envelope. Never PUTs; needs a
   * current open admission. `dedupeKey` consumes the trigger only once the lock is held.
   */
  const checkReceipt = useCallback(
    (dedupeKey?: string) => {
      const frozen = intentEnvelope(intentRef.current);
      const status = intentRef.current.status;
      if (
        !frozen ||
        (status !== 'admitted' &&
          status !== 'awaiting_ack' &&
          status !== 'blocked') ||
        attemptRef.current
      ) {
        return;
      }
      if (admission && !admitted(admission)) {
        return;
      }
      const key = dedupeKey
        ? `${frozen.operationId}:${dedupeKey}:${admission?.root?.barrier ?? 0}`
        : null;
      if (key && consumedChecksRef.current.has(key)) {
        return;
      }
      let capture = captureRef.current;
      if (!capture || !fence.isCurrent(capture)) {
        try {
          capture = fence.capture();
        } catch {
          return;
        }
        captureRef.current = capture;
      }
      if (key) consumedChecksRef.current.add(key);
      const lock = {};
      attemptRef.current = lock;
      void runReceiptCheck(lock, frozen, capture, false, () => true);
    },
    [admission, admitted, fence, runReceiptCheck],
  );

  /** Parent trigger when an open authorized snapshot has no resolution; receipt is the proof. */
  const checkReceiptAfterSnapshot = useCallback(
    (viewVersion?: number) => checkReceipt(String(viewVersion ?? '')),
    [checkReceipt],
  );

  // Root recovery: one receipt check for a retained admitted/ambiguous envelope.
  const rootBarrier = admission?.root ? admission.root.barrier : -1;
  const rootSeen = useRef(rootBarrier);
  useEffect(() => {
    if (rootSeen.current === rootBarrier) {
      return;
    }
    rootSeen.current = rootBarrier;
    if (rootBarrier >= 0) {
      checkReceipt(`root-${rootBarrier}`);
    }
  }, [rootBarrier, checkReceipt]);

  async function submitChoice(input: {
    expectedRevision: number;
    interactionId: string;
    optionId: string;
  }) {
    if (attemptRef.current || intentEnvelope(intentRef.current)) {
      return;
    }
    // Invocation check with the exact rendered admission; no recapture in an old closure.
    if (!admitted(admission)) {
      return;
    }
    let capture: OwnerCapture;
    try {
      // Capture before digest/first await; frozen with this operation, never reacquired.
      capture = fence.capture();
    } catch {
      return;
    }
    // Reserve synchronously before any await so a second click cannot allocate another UUID.
    const id = {};
    attemptRef.current = id;
    let started = false;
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
      // Stale activation/relogin or closed gate: no pointer, dispatch or mutation.
      assertCurrentOwner(capture);
      if (
        attemptRef.current !== id ||
        intentEnvelope(intentRef.current) ||
        !admitted(admission)
      ) {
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
      send({ type: 'begin', envelope });
      started = true;
      void dispatchAttempt({ id, envelope, capture, admission });
    } catch {
      // Pre-dispatch failure with nothing persisted releases to idle.
    } finally {
      if (!started && attemptRef.current === id) {
        attemptRef.current = null;
      }
    }
  }

  function retryFrozen() {
    const envelope = intentEnvelope(intentRef.current);
    const status = intentRef.current.status;
    if (!envelope || attemptRef.current) {
      return;
    }
    // Admitted means Nest already has the operation; a known receipt mismatch blocks resend.
    if (
      (status !== 'awaiting_ack' && status !== 'blocked') ||
      mismatchRef.current.has(envelope.operationId)
    ) {
      return;
    }
    // Deliberate retry uses the current render's admission; a stale closure is refused.
    if (!admitted(admission)) {
      return;
    }
    let capture = captureRef.current;
    if (!capture || !fence.isCurrent(capture)) {
      try {
        capture = fence.capture();
      } catch {
        return;
      }
      captureRef.current = capture;
    }
    const id = {};
    attemptRef.current = id;
    send({ type: 'begin', envelope });
    void dispatchAttempt({ id, envelope, capture, admission });
  }

  const envelope = intentEnvelope(intent);
  const pending = mutationPending || intent.status === 'submitting';
  const error =
    intent.status === 'awaiting_ack' ||
    intent.status === 'conflict' ||
    intent.status === 'blocked' ||
    intent.status === 'failed'
      ? intent.message
      : '';
  const canRetrySame =
    !!envelope &&
    (intent.status === 'awaiting_ack' || intent.status === 'blocked') &&
    !mismatchRef.current.has(envelope.operationId);

  return {
    intentStatus: intent.status,
    envelope,
    pending,
    error,
    canRetrySame,
    submitChoice,
    retryFrozen,
    checkReceiptAfterSnapshot,
    /** Explicit read-only Check saved choice; never PUTs. */
    checkSavedChoice: () => checkReceipt(),
    /** Compatibility alias: only performs the receipt check, never a blind clear. */
    clearAfterSettlement: checkReceiptAfterSnapshot,
    acceptSnapshot,
  };
}
