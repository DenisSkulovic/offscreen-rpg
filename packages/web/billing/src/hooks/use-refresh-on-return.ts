'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { billingOptions, confirmMembership } from '../queries';

/** `none`: not opened from the payment pages. `idle`: not asked yet. */
type ReturnStatus = 'none' | 'idle' | 'pending' | 'success' | 'error';

/**
 * After the payment pages, asks the server once to confirm with the payment service; the return
 * itself proves nothing (BLW-5). The answer replaces the membership read before; one that the
 * payment service did not confirm ends in `error`, as no answer does (BLW-29).
 */
export function useRefreshOnReturn(
  ownerTag: string,
  returned: boolean,
): ReturnStatus {
  const client = useQueryClient();
  const sentRef = useRef(false);
  const { mutate, status, data } = useMutation({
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

  if (!returned) {
    return 'none';
  }
  // Held here, not read from the membership: a later read would take the word back.
  return data?.unconfirmed ? 'error' : status;
}
