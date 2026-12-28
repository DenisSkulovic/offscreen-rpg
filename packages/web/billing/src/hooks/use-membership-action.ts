'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { billingOptions, openPaymentPage, type PaymentPage } from '../queries';

export interface MembershipAction {
  /** Still `pending` once the page is being left. */
  status: 'idle' | 'pending' | 'failed';
  /** The page last asked for. */
  page: PaymentPage | null;
  /** Which page did not open, and why. */
  failure: { page: PaymentPage; error: Error } | null;
  open: (page: PaymentPage) => void;
}

/** Subscribe or Manage membership: one request in flight, then off to the payment service's page (BLW-4, BLW-19). */
export function useMembershipAction(ownerTag: string): MembershipAction {
  const client = useQueryClient();
  const sentRef = useRef(false);
  const request = useMutation({
    mutationFn: (page: PaymentPage, { meta }) =>
      openPaymentPage(page, { ownerTag, signal: meta?.scope }),
    // A lost answer may have opened a checkout, so the button waits for the membership as it is now.
    onError: async () => {
      await client.invalidateQueries({
        queryKey: billingOptions(ownerTag).queryKey,
      });
      sentRef.current = false;
    },
  });

  return {
    status: STATUS[request.status],
    page: request.variables ?? null,
    failure: request.isError
      ? { page: request.variables, error: request.error }
      : null,
    open: (page) => {
      // The state alone lets a second press in the same turn through.
      if (sentRef.current) {
        return;
      }
      sentRef.current = true;
      request.mutate(page, {
        // Not called once the person has left the page, so nobody is pulled away.
        onSuccess: ({ url }) => {
          // If the browser brings this page back, the membership may have changed.
          window.addEventListener('pageshow', (event) => {
            if (event.persisted) {
              window.location.reload();
            }
          });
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
