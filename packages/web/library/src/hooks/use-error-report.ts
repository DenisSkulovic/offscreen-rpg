'use client';

import { useEffect, useRef } from 'react';

/** Hands a defect that a boundary caught to the page's listener for unhandled errors, once (LW-24). */
export function useErrorReport(error: unknown) {
  // StrictMode runs the effect twice.
  const reportedRef = useRef(false);
  useEffect(() => {
    if (!reportedRef.current) {
      reportedRef.current = true;
      window.reportError(error);
    }
  }, [error]);
}
