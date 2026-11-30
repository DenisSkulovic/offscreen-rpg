'use client';

import { useRef, useState } from 'react';
import { runOwnerLifecycle } from '@/src/shared/api/web-transport';
import { useWebOwner } from '@/src/shared/api/web-owner';

/**
 * One explicit guarded sign-out per click. The transport suspends owners,
 * sends a single POST (never replayed) and navigates only after an
 * authoritative success; every other outcome stays neutral and non-destructive.
 */
export function SignOutButton() {
  const { fence } = useWebOwner();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  function signOut() {
    if (inFlight.current) return;
    let flight: ReturnType<typeof runOwnerLifecycle>;
    try {
      flight = runOwnerLifecycle(fence.capture(), 'sign-out');
    } catch {
      // Inactive/retired owner: no request was started.
      setFailed(true);
      return;
    }
    inFlight.current = true;
    setPending(true);
    setFailed(false);
    // Success navigates inside the transport; stay pending until the document leaves.
    flight.catch(() => {
      // Busy, failed/uncertain, inactive or changed/denied: neutral, no replay.
      inFlight.current = false;
      setPending(false);
      setFailed(true);
    });
  }
  return (
    <>
      <button disabled={pending} onClick={signOut}>
        {pending ? 'Signing out…' : 'Sign out'}
      </button>
      {failed && (
        <p role="alert">Sign-out could not be completed. Please try again.</p>
      )}
    </>
  );
}
