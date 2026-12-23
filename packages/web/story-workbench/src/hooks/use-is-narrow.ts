'use client';

import { useSyncExternalStore } from 'react';

const NARROW_QUERY = '(max-width: 1023px)';

function watchWidth(onChange: () => void) {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}

/** Too narrow for columns: one side panel at a time, above the center. */
export function useIsNarrow(): boolean {
  return useSyncExternalStore(
    watchWidth,
    () => window.matchMedia(NARROW_QUERY).matches,
    () => false,
  );
}
