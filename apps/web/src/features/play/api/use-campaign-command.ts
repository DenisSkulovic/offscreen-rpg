'use client';

import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  allocateStorySnapshotEpoch,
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
  url: string;
  body: unknown;
  /** In-memory capture frozen with the operation (never persisted). */
  capture: OwnerCapture;
};

const unconfirmedMessage =
  'Could not confirm the result. Retry the same request or reload to recover saved state.';

export function useCampaignCommand(
  storyId: string,
  onSnapshot: (completion: SnapshotCompletion) => void,
) {
  const queryClient = useQueryClient();
  const fence = useWebOwnerFence();
  const saved = useRef<FrozenCampaignEnvelope | null>(null);
  const [message, setMessage] = useState('');
  const [retry, setRetry] = useState(false);

  const isActive = (capture: OwnerCapture) => fence.isCurrent(capture);

  const mutation = useMutation({
    mutationKey: ['story', storyId, 'campaign-command'],
    networkMode: 'always',
    retry: 0,
    mutationFn: async (envelope: FrozenCampaignEnvelope) => {
      const { capture } = envelope;
      // Allocated immediately before the actual PUT, under the frozen capture.
      const epoch = allocateStorySnapshotEpoch(queryClient, capture);
      const response = await submitStoryJson(capture, {
        url: envelope.url,
        body: envelope.body,
      });
      assertCurrentOwner(capture);
      return { response, epoch, capture, envelope };
    },
    onSuccess: async ({ response, epoch, capture, envelope }) => {
      if (!isActive(capture) || saved.current !== envelope) {
        return;
      }
      if (response.status === 409) {
        // Domain conflict: own epoch allocated before this GET, same capture.
        const conflictEpoch = allocateStorySnapshotEpoch(queryClient, capture);
        const snapshot = await readStorySnapshot(capture, storyId);
        assertCurrentOwner(capture);
        saved.current = null;
        setRetry(false);
        onSnapshot({ capture, requestEpoch: conflictEpoch, snapshot });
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
      saved.current = null;
      setRetry(false);
      onSnapshot({ capture, requestEpoch: epoch, snapshot });
      setMessage('Saved.');
    },
    onError: (_error, envelope) => {
      // Stale/inactive owner failures (incl. owner-changed 409) produce no effect.
      if (!isActive(envelope.capture) || saved.current !== envelope) {
        return;
      }
      setRetry(true);
      setMessage(unconfirmedMessage);
    },
  });

  function send(route?: string, body?: unknown) {
    if (mutation.isPending || (route && saved.current)) {
      return;
    }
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
      saved.current = {
        url: `/stories/${storyId}/${route}/${crypto.randomUUID()}`,
        body,
        capture,
      };
      setRetry(false);
    } else if (saved.current && !fence.isCurrent(saved.current.capture)) {
      // Explicit user retry of the same frozen operation under the current owner.
      try {
        saved.current = { ...saved.current, capture: fence.capture() };
      } catch {
        return;
      }
    }
    if (!saved.current) {
      return;
    }
    setMessage('');
    mutation.mutate(saved.current);
  }

  return {
    send,
    busy: mutation.isPending,
    message,
    retry: retry && saved.current !== null,
  };
}
