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
  /** Mount generation that created the attempt; effect cleanup invalidates it. */
  mount: object;
};

type CheckOutcome = 'started' | 'pending' | 'consumed' | 'denied';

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
  /** Mounted-controller lifetime generation; null while unmounted (D1 custody). */
  const mountRef = useRef<object | null>(null);
  /** Eligible receipt-check triggers whose lock was busy; reconsidered on release. */
  const pendingChecksRef = useRef<
    Map<string, { dedupeKey: string; barrier: number }>
  >(new Map());
  const checkReceiptRef = useRef<
    ((dedupeKey?: string, expectedBarrier?: number) => CheckOutcome) | null
  >(null);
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

  // Declared before every other effect: its setup precedes and its cleanup precedes
  // theirs. Cleanup ends the generation and drops all local custody (the durable
  // storage pointer survives); Strict Mode replay therefore starts from idle.
  useEffect(() => {
    const generation = {};
    mountRef.current = generation;
    return () => {
      if (mountRef.current === generation) {
        mountRef.current = null;
      }
      attemptRef.current = null;
      captureRef.current = null;
      intentRef.current = { status: 'idle' };
      mismatchRef.current.clear();
      consumedChecksRef.current.clear();
      pendingChecksRef.current.clear();
      dispatch({ type: 'reset' });
    };
  }, [viewerId, storyId]);

  /** Releases only the caller's own lock, then reconsiders pending current triggers. */
  const releaseAttempt = useCallback((id: object) => {
    if (attemptRef.current !== id) {
      return;
    }
    attemptRef.current = null;
    const pendingChecks = pendingChecksRef.current;
    if (!mountRef.current || pendingChecks.size === 0) {
      return;
    }
    const triggers = [...pendingChecks.values()];
    pendingChecks.clear();
    for (const trigger of triggers) {
      checkReceiptRef.current?.(trigger.dedupeKey, trigger.barrier);
    }
  }, []);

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
      mountRef.current === attempt.mount &&
      attemptRef.current === attempt.id &&
      isActive(attempt.capture) &&
      attempt.envelope.viewerId === viewerId &&
      attempt.envelope.storyId === storyId &&
      intentEnvelope(intentRef.current) === attempt.envelope,
    [isActive, viewerId, storyId],
  );

  const { mutateAsync, isPending: mutationPending } = useMutation({
    mutationKey: ['viewer', viewerId, 'story', storyId, 'resolution-command'],
    networkMode: 'always',
    retry: 0,
    mutationFn: async (attempt: Attempt) => {
      const { envelope, capture } = attempt;
      // Immediately before the actual guarded transport (mode included).
      if (!matches(attempt) || !admitted(attempt.admission)) {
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
        releaseAttempt(attempt.id);
      }
    },
    [mutateAsync, releaseAttempt],
  );

  /**
   * Receipt (+ optional guarded snapshot) check for a frozen envelope. Reads are
   * independent; only a validated settled receipt for the exact envelope clears it.
   * Caller must hold `lock` as attemptRef.
   */
  const runReceiptCheck = useCallback(
    async (attempt: Attempt, withSnapshot: boolean) => {
      const { envelope: recovered, capture } = attempt;
      // Exact mount, lock, owner capture and frozen envelope identity.
      const live = () => matches(attempt);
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
        releaseAttempt(attempt.id);
      }
    },
    [queryClient, viewerId, storyId, matches, acceptSnapshot, send, releaseAttempt],
  );

  // Mount recovery. The mount cleanup above resets custody, so a Strict Mode
  // setup/cleanup/replay re-reads storage instead of losing the cancelled start.
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || attemptRef.current || intentEnvelope(intentRef.current)) {
      return;
    }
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
    if (!stored || stored.viewerId !== viewerId || stored.storyId !== storyId) {
      return;
    }
    captureRef.current = capture;
    const attempt: Attempt = {
      id: {},
      envelope: stored,
      capture,
      admission: undefined,
      mount,
    };
    attemptRef.current = attempt.id;
    send({ type: 'begin', envelope: stored });
    void runReceiptCheck(attempt, true);
  }, [viewerId, storyId, fence, send, runReceiptCheck]);

  /**
   * Read-only receipt Check for an admitted/ambiguous envelope. Never PUTs; needs a
   * current open admission. `dedupeKey` consumes the trigger only once the lock is
   * held; a trigger met while the lock is busy stays pending and is reconsidered when
   * the matching attempt releases (no polling).
   */
  const checkReceipt = useCallback(
    (dedupeKey?: string, expectedBarrier?: number): CheckOutcome => {
      const mount = mountRef.current;
      if (!mount) {
        return 'denied';
      }
      const barrier = admission?.root?.barrier ?? 0;
      if (expectedBarrier !== undefined && expectedBarrier !== barrier) {
        return 'consumed';
      }
      if (attemptRef.current) {
        if (dedupeKey) {
          pendingChecksRef.current.set(`${dedupeKey}:${barrier}`, {
            dedupeKey,
            barrier,
          });
          return 'pending';
        }
        return 'denied';
      }
      const frozen = intentEnvelope(intentRef.current);
      const status = intentRef.current.status;
      if (
        !frozen ||
        (status !== 'admitted' &&
          status !== 'awaiting_ack' &&
          status !== 'blocked')
      ) {
        return 'consumed';
      }
      if (admission && !admitted(admission)) {
        return 'denied';
      }
      const key = dedupeKey
        ? `${frozen.operationId}:${dedupeKey}:${barrier}`
        : null;
      if (key && consumedChecksRef.current.has(key)) {
        return 'consumed';
      }
      let capture = captureRef.current;
      if (!capture || !fence.isCurrent(capture)) {
        try {
          capture = fence.capture();
        } catch {
          return 'denied';
        }
        captureRef.current = capture;
      }
      if (key) consumedChecksRef.current.add(key);
      const attempt: Attempt = {
        id: {},
        envelope: frozen,
        capture,
        admission,
        mount,
      };
      attemptRef.current = attempt.id;
      void runReceiptCheck(attempt, false);
      return 'started';
    },
    [admission, admitted, fence, runReceiptCheck],
  );
  useEffect(() => {
    checkReceiptRef.current = checkReceipt;
  }, [checkReceipt]);

  /** Parent trigger when an open authorized snapshot has no resolution; receipt is the proof. */
  const checkReceiptAfterSnapshot = useCallback(
    (viewVersion?: number) => {
      checkReceipt(String(viewVersion ?? ''));
    },
    [checkReceipt],
  );

  // Root recovery: one receipt check for a retained admitted/ambiguous envelope.
  // The barrier is consumed only once the trigger is held (lock or pending) or moot.
  const rootBarrier = admission?.root ? admission.root.barrier : -1;
  const rootSeen = useRef(rootBarrier);
  useEffect(() => {
    if (rootSeen.current === rootBarrier) {
      return;
    }
    if (rootBarrier < 0) {
      rootSeen.current = rootBarrier;
      return;
    }
    if (checkReceipt(`root-${rootBarrier}`) !== 'denied') {
      rootSeen.current = rootBarrier;
    }
  }, [rootBarrier, checkReceipt]);

  async function submitChoice(input: {
    expectedRevision: number;
    interactionId: string;
    optionId: string;
  }) {
    const mount = mountRef.current;
    if (!mount || attemptRef.current || intentEnvelope(intentRef.current)) {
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
        mountRef.current !== mount ||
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
      void dispatchAttempt({ id, envelope, capture, admission, mount });
    } catch {
      // Pre-dispatch failure with nothing persisted releases to idle.
    } finally {
      if (!started) {
        releaseAttempt(id);
      }
    }
  }

  function retryFrozen() {
    const envelope = intentEnvelope(intentRef.current);
    const status = intentRef.current.status;
    const mount = mountRef.current;
    if (!mount || !envelope || attemptRef.current) {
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
    void dispatchAttempt({ id, envelope, capture, admission, mount });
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
    checkSavedChoice: () => {
      checkReceipt();
    },
    /** Compatibility alias: only performs the receipt check, never a blind clear. */
    clearAfterSettlement: checkReceiptAfterSnapshot,
    acceptSnapshot,
  };
}
