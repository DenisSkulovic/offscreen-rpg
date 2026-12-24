'use client';

import { useEffect, useRef, useState } from 'react';
import { failedSignInAddress } from '../address';
import { authClient } from '../auth-client';

export type SignInStatus = 'idle' | 'pending' | 'failed';

export interface SignInCommand {
  /** Still `pending` once the browser is leaving for the provider. */
  status: SignInStatus;
  signIn: () => void;
}

/**
 * Sign-in through GitHub, which returns to `destination`. Not a mutation: the sign-in page has no
 * session, so there is no owner scope and no query client around it.
 */
export function useSignIn(destination: string): SignInCommand {
  const sentRef = useRef(false);
  const [status, setStatus] = useState<SignInStatus>('idle');

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        sentRef.current = false;
        setStatus('idle');
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, []);

  async function send() {
    const { error } = await authClient.signIn.social({
      provider: 'github',
      callbackURL: destination,
      errorCallbackURL: failedSignInAddress(destination),
    });
    if (error) {
      throw new Error('Sign-in did not start');
    }
  }

  return {
    status,
    signIn: () => {
      // The state alone lets a second press in the same turn through.
      if (sentRef.current) {
        return;
      }
      sentRef.current = true;
      setStatus('pending');
      send().catch(() => {
        sentRef.current = false;
        setStatus('failed');
      });
    },
  };
}
