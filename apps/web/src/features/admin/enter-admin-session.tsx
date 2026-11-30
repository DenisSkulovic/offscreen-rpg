'use client';

import { useRef, useState } from 'react';
import { runOwnerLifecycle } from '@/src/shared/api/web-transport';
import { useWebOwner } from '@/src/shared/api/web-owner';
import { resolveSafeControlDestination } from './safe-control-destination';

/**
 * One explicit guarded staff-enter per click, from the player owner. The
 * transport validates (never adopts or stores) the new staff tag, sends a single
 * never-replayed POST and hard-navigates only after authoritative success.
 */
export function EnterAdminSessionButton({
  returnTo = '/control',
}: {
  returnTo?: string;
}) {
  const { fence } = useWebOwner();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const resolved = resolveSafeControlDestination(returnTo);
  const destination = resolved === '/control/enter' ? '/control' : resolved;

  function onEnter() {
    if (inFlight.current) return;
    let flight: ReturnType<typeof runOwnerLifecycle>;
    try {
      flight = runOwnerLifecycle(fence.capture(), 'staff-enter', destination);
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
    <div>
      <button type="button" disabled={pending} onClick={onEnter}>
        {pending ? 'Entering Offscreen Control…' : 'Enter Offscreen Control'}
      </button>
      {failed ? (
        <p role="alert">Admin session could not start. Please try again.</p>
      ) : null}
    </div>
  );
}
