'use client';

import { useEffect } from 'react';
import { archiveHref } from '../address';

/** Once the latest passage is known, names it in the address in place, so a reload never moves to a newer one (LW-2). */
export function usePassageInAddress(
  storyId: string,
  passage: number | undefined,
) {
  useEffect(() => {
    if (passage !== undefined) {
      window.history.replaceState(null, '', archiveHref(storyId, { passage }));
    }
  }, [storyId, passage]);
}
