'use client';

import { type RefObject, useRef, useState } from 'react';

/**
 * Before the panels go: focus in them, or already lost because the evidence it was on is gone,
 * moves to the content they surround.
 */
function keepFocusInCenter(
  root: HTMLElement | null,
  center: HTMLElement | null,
) {
  const focused = document.activeElement;
  const inPanels = !!root?.contains(focused) && !center?.contains(focused);
  if (inPanels || focused === null || focused === document.body) {
    center?.focus({ preventScroll: true });
  }
}

export interface Concealment {
  concealed: boolean;
  rootRef: RefObject<HTMLDivElement | null>;
  centerRef: RefObject<HTMLDivElement | null>;
  conceal: () => void;
}

/** Whether the reads of this identity answered 404: no grant, or no such story. */
export function useConcealment(identity: string): Concealment {
  const [concealedIdentity, setConcealedIdentity] = useState<string>();
  const rootRef = useRef<HTMLDivElement>(null);
  const centerRef = useRef<HTMLDivElement>(null);
  return {
    concealed: concealedIdentity === identity,
    rootRef,
    centerRef,
    conceal: () => {
      keepFocusInCenter(rootRef.current, centerRef.current);
      setConcealedIdentity(identity);
    },
  };
}
