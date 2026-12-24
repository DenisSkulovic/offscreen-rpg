'use client';

import { useMutation } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef } from 'react';
import { ApiError } from '@offscreen/web-http';
import { authClient } from '../auth-client';

export interface SignOutCommand {
  /** Still `pending` once the page is being left. */
  status: 'idle' | 'pending' | 'failed';
  signOut: () => void;
}

/** Signs out, and leaves the page only after the server has revoked the session. */
export function useSignOut(): SignOutCommand {
  const sentRef = useRef(false);
  const request = useMutation({
    mutationFn: async (_: null, { meta }) => {
      const { error } = await authClient.signOut({
        fetchOptions: meta && { signal: meta.scope },
      });
      if (error) {
        throw new ApiError(error.status, 'sign_out_refused');
      }
    },
    // Not a callback of `mutate`: the session is gone, also if this control no longer is on the page.
    onSuccess: () => {
      window.location.assign('/sign-in');
    },
    onError: () => {
      sentRef.current = false;
    },
  });

  const handlePageShow = useEffectEvent((event: PageTransitionEvent) => {
    if (event.persisted && request.isSuccess) {
      window.location.reload();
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
