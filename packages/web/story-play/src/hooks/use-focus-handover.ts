'use client';

import { type RefObject, useEffectEvent, useLayoutEffect, useRef } from 'react';

/**
 * The ref of a control that may be withdrawn while it has the focus, which would drop it to the
 * top of the page: it goes to the target instead, and nothing scrolls.
 */
export function useFocusHandover<E extends HTMLElement>(
  targetRef: RefObject<HTMLElement | null>,
): RefObject<E | null> {
  const controlRef = useRef<E>(null);
  const handOver = useEffectEvent((control: E | null) => {
    if (control && control === document.activeElement) {
      targetRef.current?.focus({ preventScroll: true });
    }
  });
  // A layout effect is cleaned up while the control is still on the page.
  useLayoutEffect(() => {
    const control = controlRef.current;
    return () => {
      handOver(control);
    };
  }, []);
  return controlRef;
}
