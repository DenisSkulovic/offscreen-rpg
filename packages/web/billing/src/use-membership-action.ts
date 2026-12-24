'use client';

import { useMutation } from '@tanstack/react-query';
import { problemSchema, requestJson } from '@offscreen/web-http';
import { refusalText } from './refusals';
import { BILLING_PATH, redirectSchema } from './wire';

type Action = 'checkout' | 'portal';

/** Subscribe or Manage membership: one request in flight, then off to Stripe's page (BLW-4). */
export function useMembershipAction(ownerTag: string) {
  const request = useMutation({
    // Never paused and sent later (BLW-4).
    networkMode: 'always',
    retry: false,
    mutationFn: (action: Action, { meta }) =>
      requestJson({
        path: `${BILLING_PATH}/${action}`,
        method: 'POST',
        ownerTag,
        schema: redirectSchema,
        problemSchema,
        // Cancelled once the session scope is known to be over.
        ...(meta?.scope instanceof AbortSignal && { signal: meta.scope }),
      }),
  });

  return {
    // Still busy after success: the page is being left.
    busy: request.isPending || request.isSuccess,
    message: request.isError ? refusalText(request.error) : null,
    go: (action: Action) => {
      request.mutate(action, {
        // Not called once the participant has left the page, so nobody is pulled away.
        onSuccess: ({ url }) => {
          window.location.assign(url);
        },
      });
    },
  };
}
