'use client';

import { useEffect, useRef, useState } from 'react';
import {
  billingViewSchema,
  type BillingView,
} from '@offscreen/billing/schemas';
import { ApiError, problemSchema, requestJson } from '@offscreen/web-http';
import { BILLING_PATH, redirectSchema } from './wire';

const REFUSALS: Readonly<Record<string, string>> = {
  already_subscribed: 'You already have a membership.',
  no_customer: 'There is no membership to manage yet.',
  retry_later: 'The payment service did not answer. Try again in a moment.',
};

/** After Checkout, ask the server once to confirm with Stripe; the return itself proves nothing (BLW-5). */
export function useRefreshOnReturn(
  ownerTag: string,
  initial: BillingView | null,
  returned: boolean,
) {
  const [view, setView] = useState(initial);
  const [confirming, setConfirming] = useState(returned && initial !== null);
  const [message, setMessage] = useState<string | null>(null);
  const sentRef = useRef(false);

  useEffect(() => {
    if (!confirming || sentRef.current) {
      return;
    }
    sentRef.current = true;
    requestJson({
      path: `${BILLING_PATH}/refresh`,
      method: 'POST',
      ownerTag,
      schema: billingViewSchema,
      problemSchema,
    })
      .then(setView)
      .catch(() => {
        setMessage(
          'We could not confirm your membership yet. Reload the page in a moment.',
        );
      })
      .finally(() => {
        setConfirming(false);
      });
  }, [confirming, ownerTag]);

  return { view, confirming, message };
}

/** Subscribe or Manage membership: one request in flight, then off to Stripe's page (BLW-4). */
export function useMembershipAction(ownerTag: string) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function send(action: 'checkout' | 'portal') {
    setBusy(true);
    setMessage(null);
    try {
      const { url } = await requestJson({
        path: `${BILLING_PATH}/${action}`,
        method: 'POST',
        ownerTag,
        schema: redirectSchema,
        problemSchema,
      });
      window.location.assign(url);
    } catch (error) {
      setMessage(
        REFUSALS[error instanceof ApiError ? error.code : ''] ??
          'Something went wrong. Try again.',
      );
      setBusy(false);
    }
  }

  return {
    busy,
    message,
    go: (action: 'checkout' | 'portal') => {
      send(action).catch(() => {
        setBusy(false);
      });
    },
  };
}
