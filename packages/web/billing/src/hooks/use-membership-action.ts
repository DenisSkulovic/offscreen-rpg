'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef } from 'react';
import { billingOptions, openPaymentPage, type PaymentPage } from '../queries';

export interface MembershipAction {
  /** Still `pending` once the page is being left. */
  status: 'idle' | 'pending' | 'failed';
  error: Error | null;
  open: (page: PaymentPage) => void;
}

/** Subscribe or Manage membership: one request in flight, then off to the payment service's page (BLW-4). */
export function useMembershipAction(ownerTag: string): MembershipAction {
  const client = useQueryClient();
  const sentRef = useRef(false);
  const readAgain = () =>
    client.invalidateQueries({ queryKey: billingOptions(ownerTag).queryKey });

  const request = useMutation({
    mutationFn: (page: PaymentPage, { meta }) =>
      openPaymentPage(page, { ownerTag, signal: meta?.scope }),
    // A lost answer may have opened a checkout, so the button waits for the membership as it is now.
    onError: async () => {
      await readAgain();
      sentRef.current = false;
    },
  });

  const handlePageShow = useEffectEvent((event: PageTransitionEvent) => {
    if (event.persisted && request.isSuccess) {
      sentRef.current = false;
      request.reset();
      readAgain().catch(() => undefined);
    }
  });
  useEffect(() => {
    const listener = (event: PageTransitionEvent) => {
      handlePageShow(event);
    };
    window.addEventListener('pageshow', listener);
    return () => {
      window.removeEventListener('pageshow', listener);
    };
  }, []);

  return {
    status: STATUS[request.status],
    error: request.error,
    open: (page) => {
      // The state alone lets a second press in the same turn through.
      if (sentRef.current) {
        return;
      }
      sentRef.current = true;
      request.mutate(page, {
        // Not called once the participant has left the page, so nobody is pulled away.
        onSuccess: ({ url }) => {
          window.location.assign(url);
        },
      });
    },
  };
}

const STATUS = {
  idle: 'idle',
  pending: 'pending',
  success: 'pending',
  error: 'failed',
} as const;
