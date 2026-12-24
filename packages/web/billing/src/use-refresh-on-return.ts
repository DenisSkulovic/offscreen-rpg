'use client';

import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import {
  billingViewSchema,
  type BillingView,
} from '@offscreen/billing/schemas';
import { problemSchema, requestJson } from '@offscreen/web-http';
import { BILLING_PATH } from './wire';

/** After Checkout, ask the server once to confirm with Stripe; the return itself proves nothing (BLW-5). */
export function useRefreshOnReturn(
  ownerTag: string,
  initial: BillingView | null,
  returned: boolean,
) {
  const due = returned && initial !== null;
  const sentRef = useRef(false);
  const { mutate, data, isError, isSuccess } = useMutation({
    // Never paused and sent later.
    networkMode: 'always',
    retry: false,
    mutationFn: (_: null, { meta }) =>
      requestJson({
        path: `${BILLING_PATH}/refresh`,
        method: 'POST',
        ownerTag,
        schema: billingViewSchema,
        problemSchema,
        // Cancelled once the session scope is known to be over.
        ...(meta?.scope instanceof AbortSignal && { signal: meta.scope }),
      }),
  });

  useEffect(() => {
    if (due && !sentRef.current) {
      sentRef.current = true;
      mutate(null);
    }
  }, [due, mutate]);

  return {
    view: data ?? initial,
    confirming: due && !isSuccess && !isError,
    message: isError
      ? 'We could not confirm your membership yet. Reload the page in a moment.'
      : null,
  };
}
