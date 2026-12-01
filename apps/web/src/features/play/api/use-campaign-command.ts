'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  allocateStorySnapshotEpoch,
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

/** Frozen literal campaign command routes (SOURCE-MAP story-commands row). */
const CAMPAIGN_ROUTES = [
  'settings',
  'actions',
  'activity-controls',
  'action-execution-controls',
  'accepted-plan-controls',
] as const;

function isCampaignRoute(route: string): boolean {
  return (CAMPAIGN_ROUTES as readonly string[]).includes(route);
}

type FrozenCampaignEnvelope = {
  /** Unique attempt identity; the sole exclusion token is attemptRef. */
  url: string;
  body: unknown;
  /** In-memory capture frozen with the operation (never persisted). */
  capture: OwnerCapture;
};

/** One live attempt: frozen operation plus the exact admission it was started under. */
type Attempt = {
  envelope: FrozenCampaignEnvelope;
  admission: CampaignAdmission | undefined;
  /** Mount generation that created the attempt; cleanup invalidates it. */
  mount: object;
};

export type CampaignAdmission = { viewerId: string; gate: PlayAdmission };

const unconfirmedMessage =
  'Could not confirm the result. Retry the same request or reload to recover saved state.';

export function useCampaignCommand(
  storyId: string,
  onSnapshot: (completion: SnapshotCompletion) => void,
  /** Exact rendered admission (null root allowed = refusal). Absent only for legacy owner-only callers. */
  admission?: CampaignAdmission,
) {
  const queryClient = useQueryClient();
  const fence = useWebOwnerFence();
  const saved = useRef<FrozenCampaignEnvelope | null>(null);
  /** Synchronous exclusion authority, held through every async continuation. */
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
      attemptRef.current = null;
      saved.current = null;
    };
  }, [storyId]);
  const [message, setMessage] = useState('');
  const [retry, setRetry] = useState(false);

  const isActive = (capture: OwnerCapture) => fence.isCurrent(capture);
  const mine = (attempt: Attempt) =>
    mountRef.current === attempt.mount &&
    attemptRef.current === attempt &&
    saved.current === attempt.envelope &&
    isActive(attempt.envelope.capture);
  /** Invocation / pre-transport check, mode included. */
  const admitted = (gate: CampaignAdmission | undefined) => {
    if (!gate) return true;
    try {
      assertAdmission(queryClient, gate.gate);
      return true;
    } catch {
      return false;
    }
  };
  /** Completion check against the original resource token only. */
  const originalOpen = (gate: CampaignAdmission | undefined) => {
    if (!gate) return true;
    if (!gate.gate.root) return false;
    try {
      assertResourceGate(queryClient, gate.gate.root);
      return true;
    } catch {
      return false;
    }
  };

  const { mutateAsync, isPending } = useMutation({
    mutationKey: ['story', storyId, 'campaign-command'],
    networkMode: 'always',
    retry: 0,
    mutationFn: async (attempt: Attempt) => {
      const { envelope } = attempt;
      const { capture } = envelope;
      // Immediately before the actual transport.
      if (!mine(attempt) || !admitted(attempt.admission)) {
        throw new WebOwnerInactive('Campaign admission is closed');
      }
      // Allocated immediately before the actual PUT, under the frozen capture.
      const epoch = allocateStorySnapshotEpoch(queryClient, capture);
      const response = await submitStoryJson(capture, {
        url: envelope.url,
        body: envelope.body,
      });
      assertCurrentOwner(capture);
      return { response, epoch, attempt };
    },
    onSuccess: async ({ response, epoch, attempt }) => {
      const { envelope } = attempt;
      const { capture } = envelope;
      if (!mine(attempt)) {
        return;
      }
      if (!originalOpen(attempt.admission)) {
        // Refused completion: keep the frozen operation, no write, clear or feedback.
        setRetry(true);
        return;
      }
      if (response.status === 409) {
        // Domain conflict: exact guarded reader (own epoch, source marker) when admitted.
        let completion: SnapshotCompletion;
        if (attempt.admission) {
          const read = await readPlayStorySnapshot(
            queryClient,
            capture,
            attempt.admission.viewerId,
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
          setRetry(true);
          return;
        }
        saved.current = null;
        setRetry(false);
        onSnapshot(completion);
        setMessage(
          'The saved state changed or these settings are locked. Review the latest state.',
        );
        return;
      }
      if (response.status === 400) {
        saved.current = null;
        setRetry(false);
        setMessage(
          'These values are not supported. Review the settings and try again.',
        );
        return;
      }
      if (!response.ok) {
        setRetry(true);
        setMessage(unconfirmedMessage);
        return;
      }
      const snapshot = await readSnapshotFromResponse(response);
      assertCurrentOwner(capture);
      if (!mine(attempt) || !originalOpen(attempt.admission)) {
        setRetry(true);
        return;
      }
      saved.current = null;
      setRetry(false);
      onSnapshot({ capture, requestEpoch: epoch, snapshot });
      setMessage('Saved.');
    },
    onError: (_error, attempt) => {
      // Stale/inactive owner failures (incl. owner-changed 409) produce no effect.
      if (!mine(attempt)) {
        return;
      }
      setRetry(true);
      // A refused gate shows no stale feedback.
      if (originalOpen(attempt.admission) && admitted(attempt.admission)) {
        setMessage(unconfirmedMessage);
      }
    },
  });

  function send(route?: string, body?: unknown) {
    // Ref, not React pending state, is the exclusion authority.
    const mount = mountRef.current;
    if (!mount || attemptRef.current || (route && saved.current)) {
      return;
    }
    if (!admitted(admission)) {
      return;
    }
    let envelope: FrozenCampaignEnvelope;
    if (route) {
      if (!isCampaignRoute(route)) {
        return;
      }
      // Captured synchronously before any await; frozen with this operation.
      let capture: OwnerCapture;
      try {
        capture = fence.capture();
      } catch {
        return;
      }
      envelope = {
        url: `/stories/${storyId}/${route}/${crypto.randomUUID()}`,
        body,
        capture,
      };
    } else if (saved.current) {
      envelope = saved.current;
      if (!fence.isCurrent(envelope.capture)) {
        // Deliberate retry of the same frozen operation under the current owner.
        try {
          envelope = { ...envelope, capture: fence.capture() };
        } catch {
          return;
        }
      }
    } else {
      return;
    }
    const attempt: Attempt = { envelope, admission, mount };
    attemptRef.current = attempt;
    saved.current = envelope;
    setRetry(false);
    setMessage('');
    void mutateAsync(attempt)
      .catch(() => {})
      .finally(() => {
        if (attemptRef.current === attempt) {
          attemptRef.current = null;
        }
      });
  }

  return {
    send,
    busy: isPending,
    message,
    retry: retry && saved.current !== null,
  };
}
