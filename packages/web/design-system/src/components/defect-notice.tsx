'use client';

import { useEffect, useRef } from 'react';

import { Alert, AlertTitle } from './alert';

/** In place of a region that broke; hands the defect to the browser once (DS-55). */
function DefectNotice({ title, error }: { title: string; error: unknown }) {
  // StrictMode runs the effect twice.
  const reportedRef = useRef(false);
  useEffect(() => {
    if (!reportedRef.current) {
      reportedRef.current = true;
      window.reportError(error);
    }
  }, [error]);
  return (
    <Alert role="alert" variant="destructive">
      <AlertTitle>{title}</AlertTitle>
    </Alert>
  );
}

export { DefectNotice };
