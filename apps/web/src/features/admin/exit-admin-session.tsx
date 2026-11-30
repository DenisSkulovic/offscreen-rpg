'use client';

import { useRef, useState } from 'react';
import { runOwnerLifecycle } from '@/src/shared/api/web-transport';
import { useWebOwner } from '@/src/shared/api/web-owner';
import { DEFAULT_SAFE_CONTROL_ENTRY } from './safe-control-destination';

/**
 * One explicit guarded staff-exit per click, from the staff owner. Only an
 * authoritative success retires the staff owner (never the player owner) and
 * navigates; failure or uncertainty is neutral, with no clear and no replay.
 */
export function ExitAdminSessionButton() {
  const { fence } = useWebOwner();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  function onExit() {
    if (inFlight.current) return;
    let flight: ReturnType<typeof runOwnerLifecycle>;
    try {
      flight = runOwnerLifecycle(fence.capture(), 'staff-exit', DEFAULT_SAFE_CONTROL_ENTRY);
    } catch {
      setFailed(true);
      return;
    }
    inFlight.current = true;
    setPending(true);
    setFailed(false);
    flight.catch(() => {
      inFlight.current = false;
      setPending(false);
      setFailed(true);
    });
  }

  return (
    <>
      <button type="button" disabled={pending} onClick={onExit}>
        {pending ? 'Leaving…' : 'Exit Admin session'}
      </button>
      {failed ? (
        <p role="alert">Admin session could not be ended. Please try again.</p>
      ) : null}
    </>
  );
}
