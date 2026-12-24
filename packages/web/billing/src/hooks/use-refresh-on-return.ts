'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { billingOptions, confirmMembership } from '../queries';

export type ReturnStatus = 'none' | 'confirming' | 'answered' | 'unanswered';

/**
 * After the payment pages, asks the server once to confirm with the payment service; the return
 * itself proves nothing (BLW-5). The answer replaces the membership read before.
 */
export function useRefreshOnReturn(
  ownerTag: string,
  returned: boolean,
): ReturnStatus {
  const client = useQueryClient();
  const sentRef = useRef(false);
  const { mutate, status } = useMutation({
    mutationFn: (_: null, { meta }) =>
      confirmMembership({ ownerTag, signal: meta?.scope }),
    onSuccess: async (view) => {
      const { queryKey } = billingOptions(ownerTag);
      // A read sent earlier must not put the older membership back.
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, view);
    },
  });

  useEffect(() => {
    if (returned && !sentRef.current) {
      sentRef.current = true;
      mutate(null);
    }
  }, [returned, mutate]);

  return returned ? STATUS[status] : 'none';
}

const STATUS = {
  idle: 'confirming',
  pending: 'confirming',
  success: 'answered',
  error: 'unanswered',
} as const;
