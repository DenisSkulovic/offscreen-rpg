'use client';

import { useEffect, useRef, useState } from 'react';
import { problemSchema, requestJson } from '@offscreen/web-http';
import { refusalText } from './refusals';
import { BILLING_PATH, redirectSchema } from './wire';

/** Subscribe or Manage membership: one request in flight, then off to Stripe's page (BLW-4). */
export function useMembershipAction(ownerTag: string) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const onPageRef = useRef(false);

  useEffect(() => {
    onPageRef.current = true;
    return () => {
      onPageRef.current = false;
    };
  }, []);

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
      // Whoever left the page meanwhile is not pulled away from where they are now.
      if (onPageRef.current) {
        window.location.assign(url);
      }
    } catch (error) {
      setMessage(refusalText(error));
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
