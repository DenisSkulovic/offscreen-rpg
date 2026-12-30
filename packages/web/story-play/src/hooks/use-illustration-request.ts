'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { type AskedOffer, postIllustration } from '../illustration-requests';
import { passagesKey, storyViewOptions } from '../queries';

interface UseIllustrationRequestOptions {
  ownerTag: string;
  storyId: string;
  passage: number;
  /** Absent for the one illustration of a passage without offers. */
  offer?: AskedOffer;
}

export interface IllustrationRequest {
  status: 'idle' | 'pending' | 'failed';
  error: Error | null;
  ask: () => void;
}

/** Asks for an illustration of a passage: one request in flight, never sent again by itself (SPW-74). */
export function useIllustrationRequest({
  ownerTag,
  storyId,
  passage,
  offer,
}: UseIllustrationRequestOptions): IllustrationRequest {
  const client = useQueryClient();
  const sentRef = useRef(false);
  const request = useMutation({
    mutationFn: (_: undefined, { meta }) =>
      postIllustration({
        ownerTag,
        storyId,
        passage,
        offer,
        signal: meta?.scope,
      }),
    // Pending until all of it is read again: the next press is offered only as the server reports then.
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({
          queryKey: storyViewOptions(ownerTag, storyId).queryKey,
        }),
        client.invalidateQueries({ queryKey: passagesKey(ownerTag, storyId) }),
      ]);
      sentRef.current = false;
    },
  });

  return {
    status: STATUS[request.status],
    error: request.error,
    ask: () => {
      // The state alone lets a second press in the same turn through.
      if (sentRef.current) {
        return;
      }
      sentRef.current = true;
      request.mutate(undefined);
    },
  };
}

const STATUS = {
  idle: 'idle',
  pending: 'pending',
  success: 'idle',
  error: 'failed',
} as const;
