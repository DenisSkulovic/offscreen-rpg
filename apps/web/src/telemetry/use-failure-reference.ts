'use client';

import { useEffect, useRef, useState } from 'react';
import { newReference, reportError } from './send-report';

/**
 * The reference an error page shows (WEB-28): the digest of a failure on the server, which the
 * server recorded (WEB-43), or else a new reference, reported once with the error's class.
 */
export function useFailureReference(error: Error & { digest?: string }) {
  const [reference] = useState(() => error.digest ?? newReference());
  // Once per error page: a later render of the same page is the same failure.
  const reportedRef = useRef(false);
  useEffect(() => {
    if (error.digest === undefined && !reportedRef.current) {
      reportedRef.current = true;
      reportError(error, reference);
    }
  }, [error, reference]);
  return reference;
}
