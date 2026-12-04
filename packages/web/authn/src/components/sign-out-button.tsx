'use client';

import { useRef, useState } from 'react';
import { authClient } from '../auth-client';

/** Signs out only after the server has revoked the session, then leaves the page. */
export function SignOutButton() {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFailed(false);
    try {
      const result = await authClient.signOut();
      if (!result.error) {
        window.location.assign('/sign-in');
        return;
      }
    } catch {
      // fall through to the retryable message
    }
    setFailed(true);
    setPending(false);
    inFlight.current = false;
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
