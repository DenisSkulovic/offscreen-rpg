'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  clearStartEnvelope,
  loadStartEnvelope,
  saveStartEnvelope,
  type FrozenStartEnvelope,
} from '@/src/shared/api/start-intent-store';
import { readLatestOpening } from '@/src/shared/api/opening-query';
import { queryKeys } from '@/src/shared/api/query-keys';
import {
  assertClientCapture,
  assertCurrentOwner,
  useWebOwnerFence,
  type OwnerCapture,
} from '@/src/shared/api/web-owner';
import { webFetch } from '@/src/shared/api/web-transport';
import type { OpeningPreview } from '@offscreen/story-interface/openings';

export type StartStoryResult =
  | { kind: 'started'; storyId: string }
  | { kind: 'conflict'; preview: OpeningPreview | null }
  | { kind: 'unauthorized' }
  | { kind: 'unavailable' };

function isStoryUuid(value: string | null): value is string {
  return Boolean(
    value &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    ),
  );
}

type StartEnvelopeCall = { capture: OwnerCapture; envelope: FrozenStartEnvelope };

async function putStartFrozen(
  capture: OwnerCapture,
  envelope: FrozenStartEnvelope,
  signal?: AbortSignal,
): Promise<StartStoryResult> {
  // Send the exact frozen campaign slice; Nest applies campaignStartSchema defaults.
  const response = await webFetch(capture, `/stories/${envelope.storyId}/start`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      candidateId: envelope.candidateId,
      expectedDraftRevision: envelope.expectedDraftRevision,
      campaign: envelope.campaign,
    }),
    timeoutMs: 15_000,
    ...(signal ? { signal } : {}),
  });
  assertCurrentOwner(capture);
  if (response.status === 401) {
    return { kind: 'unauthorized' };
  }
  if (response.status === 409) {
    let preview: OpeningPreview | null = null;
    try {
      // Same original capture; owner errors are re-checked below.
      preview = await readLatestOpening(capture, envelope.draftId);
    } catch {
      // Keep null when the latest opening cannot be refreshed.
    }
    assertCurrentOwner(capture);
    return { kind: 'conflict', preview };
  }
  if (!response.ok) {
    return { kind: 'unavailable' };
  }
  return { kind: 'started', storyId: envelope.storyId };
}

export type StartRecoveryState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'ready_retry'; envelope: FrozenStartEnvelope }
  | { status: 'blocked'; message: string }
  | { status: 'navigating'; storyId: string };

/**
 * Immutable Start intent. Captures body once; reload GETs story first and
 * never auto-PUTs. Settings changes after capture cannot alter the frozen body.
 */
export function useStartStory(args: { viewerId: string; draftId: string }) {
  const { viewerId, draftId } = args;
  const queryClient = useQueryClient();
  const fence = useWebOwnerFence();
  const envelopeRef = useRef<FrozenStartEnvelope | null>(null);
  const [recovery, setRecovery] = useState<StartRecoveryState>({
    status: 'idle',
  });
  const [message, setMessage] = useState('');
  const [conflictPreview, setConflictPreview] = useState<OpeningPreview | null>(
    null,
  );

  const mutation = useMutation({
    mutationKey: ['viewer', viewerId, 'draft', draftId, 'start-story'],
    networkMode: 'always',
    retry: 0,
    mutationFn: ({ capture, envelope }: StartEnvelopeCall) =>
      putStartFrozen(capture, envelope),
    onSuccess: (result, { capture, envelope }) => {
      // Stale owner or foreign client: no storage, state, cache or navigation effect.
      // The stored envelope is retained for explicit receipt-first recovery.
      try {
        assertClientCapture(queryClient, capture);
      } catch {
        return;
      }
      if (result.kind === 'started') {
        clearStartEnvelope(capture, envelope);
        envelopeRef.current = null;
        setMessage('');
        void queryClient.invalidateQueries({
          queryKey: queryKeys.storiesList(viewerId),
        });
        setRecovery({ status: 'navigating', storyId: result.storyId });
        window.location.assign(`/play/${result.storyId}`);
        return;
      }
      if (result.kind === 'conflict') {
        clearStartEnvelope(capture, envelope);
        envelopeRef.current = null;
        setConflictPreview(result.preview);
        setRecovery({ status: 'idle' });
        setMessage(
          'The draft or candidate changed. The current preview is shown; it was not started.',
        );
        return;
      }
      if (result.kind === 'unauthorized') {
        clearStartEnvelope(capture, envelope);
        envelopeRef.current = null;
        setRecovery({ status: 'idle' });
        setMessage('Sign in again, then retry.');
        return;
      }
      setRecovery({ status: 'ready_retry', envelope });
      setMessage(
        'The story could not be confirmed. Retry Start to recover the same story, or reload.',
      );
    },
    onError: (_error, { capture, envelope }) => {
      if (!fence.isCurrent(capture)) {
        return;
      }
      setRecovery({ status: 'ready_retry', envelope });
      setMessage(
        'The story could not be confirmed. Retry Start to recover the same story, or reload.',
      );
    },
  });

  useEffect(() => {
    const storyParam = new URLSearchParams(window.location.search).get('story');
    const storyParsed = isStoryUuid(storyParam) ? storyParam : null;
    if (!storyParsed) {
      return;
    }
    // One capture for the whole recovery; an inactive owner reads no storage.
    let capture: OwnerCapture;
    try {
      capture = fence.capture();
    } catch {
      return;
    }
    const owner = capture;
    const abort = new AbortController();
    let cancelled = false;
    const live = () => !cancelled && fence.isCurrent(owner);
    const stored = loadStartEnvelope(owner, viewerId, storyParsed);
    if (stored && stored.draftId !== draftId) {
      setRecovery({
        status: 'blocked',
        message:
          'A saved Start request does not match this draft. Reload or clear the story link before starting again.',
      });
      return;
    }
    if (stored && stored.viewerId !== viewerId) {
      clearStartEnvelope(owner, stored);
      setRecovery({
        status: 'blocked',
        message:
          'A saved Start request belongs to a different viewer and cannot be retried here.',
      });
      return;
    }
    setRecovery({ status: 'checking' });
    // Receipt-first: GET only. Never an automatic PUT; resend is an explicit user action.
    void (async () => {
      try {
        const response = await webFetch(owner, `/stories/${storyParsed}`, {
          signal: abort.signal,
        });
        if (!live()) {
          return;
        }
        if (response.status === 401) {
          setRecovery({
            status: 'blocked',
            message: 'Sign in again before recovering this Start.',
          });
          return;
        }
        if (response.ok) {
          if (stored) {
            clearStartEnvelope(owner, stored);
          }
          envelopeRef.current = null;
          setRecovery({ status: 'navigating', storyId: storyParsed });
          window.location.assign(`/play/${storyParsed}`);
          return;
        }
        if (response.status === 404) {
          if (stored) {
            envelopeRef.current = stored;
            setRecovery({ status: 'ready_retry', envelope: stored });
            setMessage(
              'Start was not confirmed. Retry the same story request, or reload.',
            );
            return;
          }
          setRecovery({
            status: 'blocked',
            message:
              'This story link has no recoverable Start body. Start again from a reviewed opening.',
          });
          return;
        }
        if (stored) {
          envelopeRef.current = stored;
          setRecovery({ status: 'ready_retry', envelope: stored });
          setMessage(
            'Could not check the story. Retry the same Start request, or reload.',
          );
          return;
        }
        setRecovery({
          status: 'blocked',
          message:
            'Could not check the story and no safe Start body is available.',
        });
      } catch {
        if (!live()) {
          return;
        }
        if (stored) {
          envelopeRef.current = stored;
          setRecovery({ status: 'ready_retry', envelope: stored });
          setMessage(
            'Could not check the story. Retry the same Start request, or reload.',
          );
          return;
        }
        setRecovery({
          status: 'blocked',
          message:
            'Could not check the story and no safe Start body is available.',
        });
      }
    })();
    return () => {
      cancelled = true;
      abort.abort();
    };
  }, [fence, viewerId, draftId]);

  // Explicit user action on the mounted owner; an inactive owner dispatches nothing.
  function tryCapture(): OwnerCapture | null {
    try {
      return fence.capture();
    } catch {
      return null;
    }
  }

  function captureAndSubmit(input: {
    candidateId: string;
    expectedDraftRevision: number;
    campaign: FrozenStartEnvelope['campaign'];
  }) {
    const capture = tryCapture();
    if (!capture) {
      return;
    }
    if (mutation.isPending || envelopeRef.current) {
      if (envelopeRef.current && !mutation.isPending) {
        mutation.mutate({ capture, envelope: envelopeRef.current });
      }
      return;
    }
    const existingStory = new URLSearchParams(window.location.search).get(
      'story',
    );
    const storyId = isStoryUuid(existingStory)
      ? existingStory
      : crypto.randomUUID();
    window.history.replaceState(
      null,
      '',
      `/stories/${draftId}/preview?story=${storyId}`,
    );
    const envelope: FrozenStartEnvelope = {
      version: 1,
      kind: 'start',
      viewerId,
      draftId,
      storyId,
      candidateId: input.candidateId,
      expectedDraftRevision: input.expectedDraftRevision,
      campaign: input.campaign,
      createdAt: Date.now(),
    };
    envelopeRef.current = envelope;
    saveStartEnvelope(capture, envelope);
    setMessage('');
    setConflictPreview(null);
    setRecovery({ status: 'idle' });
    mutation.mutate({ capture, envelope });
  }

  function retryFrozen() {
    const envelope =
      envelopeRef.current ??
      (recovery.status === 'ready_retry' ? recovery.envelope : null);
    if (!envelope || mutation.isPending) {
      return;
    }
    const capture = tryCapture();
    if (!capture) {
      return;
    }
    envelopeRef.current = envelope;
    setMessage('');
    mutation.mutate({ capture, envelope });
  }

  const frozen = envelopeRef.current;
  const pending =
    mutation.isPending ||
    recovery.status === 'checking' ||
    recovery.status === 'navigating';
  const canRetrySame =
    recovery.status === 'ready_retry' ||
    (Boolean(frozen) && Boolean(message) && !mutation.isPending);

  return {
    pending,
    message,
    canRetrySame,
    recovery,
    conflictPreview,
    frozen,
    captureAndSubmit,
    retryFrozen,
    clearConflictPreview: () => setConflictPreview(null),
  };
}
