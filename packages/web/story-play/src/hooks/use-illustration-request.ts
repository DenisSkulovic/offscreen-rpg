'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { passagesKey, postIllustration, storyViewOptions } from '../queries';

interface UseIllustrationRequestOptions {
  ownerTag: string;
  storyId: string;
  passage: number;
}

export interface IllustrationRequest {
  status: 'idle' | 'pending' | 'failed';
  error: Error | null;
  /** Sends the maximum the view reports. */
  ask: (maximum: string) => void;
}

/** Asks for the illustration of a passage: one request in flight, never sent again by itself (SPW-47). */
export function useIllustrationRequest({
  ownerTag,
  storyId,
  passage,
}: UseIllustrationRequestOptions): IllustrationRequest {
  const client = useQueryClient();
  const sentRef = useRef(false);
  const request = useMutation({
    mutationFn: (maximum: string, { meta }) =>
      postIllustration({
        ownerTag,
        storyId,
        passage,
        maximum,
        signal: meta?.scope,
      }),
    // Pending until all of it is read again: the next press must send what the server reports then.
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
    ask: (maximum) => {
      // The state alone lets a second press in the same turn through.
      if (sentRef.current) {
        return;
      }
      sentRef.current = true;
      request.mutate(maximum);
    },
  };
}

const STATUS = {
  idle: 'idle',
  pending: 'pending',
  success: 'idle',
  error: 'failed',
} as const;
