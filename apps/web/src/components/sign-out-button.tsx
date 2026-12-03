'use client';

import { useRef, useState } from 'react';
import { authClient } from '@/src/lib/auth-client';

export function SignOutButton() {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    if (inFlight.current || pending) return;
    inFlight.current = true;
    setPending(true);
    setFailed(false);
    try {
      const result = await authClient.signOut();
      if (result.error) {
        setFailed(true);
        inFlight.current = false;
        setPending(false);
        return;
      }
      window.location.assign('/sign-in');
    } catch {
      setFailed(true);
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <>
      <button type="button" disabled={pending} onClick={() => void signOut()}>
        {pending ? 'Signing out…' : 'Sign out'}
      </button>
      {failed ? (
        <p role="alert">Sign-out could not be completed. Please try again.</p>
      ) : null}
    </>
  );
}