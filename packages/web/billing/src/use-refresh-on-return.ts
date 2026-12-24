'use client';

import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import {
  billingViewSchema,
  type BillingView,
} from '@offscreen/billing/schemas';
import { problemSchema, requestJson } from '@offscreen/web-http';
import { BILLING_PATH } from './wire';

/** A person who may just have paid is told no state; a member keeps the one last known (BLW-5). */
const isMember = (view: BillingView | null): boolean =>
  view?.canManage === true && !view.canSubscribe;

/** After the payment pages, ask the server once to confirm with Stripe; the return itself proves nothing (BLW-5). */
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

  const view = data ?? initial;
  const confirming = due && !isSuccess && !isError;
  // Unanswered, or still in progress after the answer: the participant may have paid all the same.
  const isUnconfirmed = isError || (isSuccess && data.checkoutInProgress);
  return {
    view,
    confirming,
    hidesState: isUnconfirmed && !isMember(view),
    message: isUnconfirmed
      ? 'We could not confirm your membership yet. Reload the page in a moment.'
      : null,
  };
}
