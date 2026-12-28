'use client';

import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { ApiError } from '@offscreen/web-http';
import { authClient } from '../auth-client';
import { useScope } from './use-page-scope';

export interface SignOutCommand {
  /** Still `pending` once the page is being left. */
  status: 'idle' | 'pending' | 'failed';
  signOut: () => void;
}

/** Signs out, and leaves the page only after the server has revoked the session. */
export function useSignOut(): SignOutCommand {
  const scope = useScope('A sign-out');
  const sentRef = useRef(false);
  const request = useMutation({
    mutationFn: async (_: null, { meta }) => {
      const { error } = await authClient.signOut({
        fetchOptions: {
          // A page ends only its own session (AW-29).
          headers: { 'X-Offscreen-Owner': scope.ownerTag },
          ...(meta && { signal: meta.scope }),
        },
      });
      if (error) {
        throw new ApiError(error.status, error.code ?? 'sign_out_refused');
      }
    },
    // Not a callback of `mutate`: the session is gone, also if this control no longer is on the page.
    onSuccess: () => {
      scope.signedOut();
      // On the document, not the control: the browser may bring back any page of the ended session.
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) {
          window.location.reload();
        }
      });
      window.location.assign('/sign-in');
    },
    onError: () => {
      sentRef.current = false;
    },
  });

  return {
    status: STATUS[request.status],
    signOut: () => {
      // The state alone lets a second press in the same turn through.
      if (sentRef.current) {
        return;
      }
      sentRef.current = true;
      request.mutate(null);
    },
  };
}

const STATUS = {
  idle: 'idle',
  pending: 'pending',
  success: 'pending',
  error: 'failed',
} as const;
