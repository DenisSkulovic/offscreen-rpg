'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { type OfferedRetry, postRetry, startStateOptions } from '../queries';

export interface RetryStart {
  status: 'idle' | 'pending' | 'failed';
  error: Error | null;
  retry: (offered: OfferedRetry) => void;
}

/** The retry of a start's failed setup or opening: one request in flight, after which the start is read again (STW-24, STW-78). */
export function useRetryStart(
  ownerTag: string,
  clientKey: string,
  storyId: string,
): RetryStart {
  const client = useQueryClient();
  const sentRef = useRef(false);
  const { mutate, status, error } = useMutation({
    mutationFn: (offered: OfferedRetry, { meta }) =>
      postRetry(ownerTag, storyId, offered, meta?.scope),
    // A failed answer may hide a retry that was received.
    onSettled: async () => {
      await client.invalidateQueries({
        queryKey: startStateOptions(ownerTag, clientKey).queryKey,
      });
      sentRef.current = false;
    },
  });
  return {
    status: STATUS[status],
    error,
    retry: (offered) => {
      // The state alone lets a second press in the same turn through.
      if (!sentRef.current) {
        sentRef.current = true;
        mutate(offered);
      }
    },
  };
}

const STATUS = {
  idle: 'idle',
  pending: 'pending',
  success: 'idle',
  error: 'failed',
} as const;
