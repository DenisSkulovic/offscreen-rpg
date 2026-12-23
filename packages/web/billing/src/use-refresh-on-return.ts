'use client';

import { useEffect, useRef, useState } from 'react';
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
