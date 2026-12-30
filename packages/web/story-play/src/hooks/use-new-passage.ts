'use client';

import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { StoryView } from '@offscreen/story-play/schemas';

/** Whether the top of the passage is on screen, so replacing it moves nothing being read. */
function inView(element: HTMLElement | null): boolean {
  if (!element) {
    return true;
  }
  const { top } = element.getBoundingClientRect();
  return top >= 0 && top < window.innerHeight;
}

export interface NewPassage {
  /** The passage on the screen is newer than the one it opened on. */
  settled: boolean;
  /** A newer passage waits for a reader who is elsewhere on the page. */
  offered: boolean;
  /** The reader has come to the passage on the screen: it is in view, or they went to it. */
  reached: boolean;
  dismiss: () => void;
}

/**
 * The passage the screen opened on, and a newer one offered to a reader elsewhere on the
 * page. Nothing here moves focus or scrolls.
 */
export function useNewPassage(
  view: StoryView | undefined,
  headingRef: RefObject<HTMLHeadingElement | null>,
): NewPassage {
  const publicationId = view ? (view.passage?.number ?? null) : undefined;
  const [openedId, setOpenedId] = useState<number | null>();
  if (publicationId !== undefined && openedId === undefined) {
    setOpenedId(publicationId);
  }
  const [offer, setOffer] = useState<number | null>(null);
  /** The passage whose place on the screen was last looked at. */
  const [placed, setPlaced] = useState<number | null>();
  const lastIdRef = useRef<number | null>(undefined);
  useLayoutEffect(() => {
    if (publicationId === undefined || publicationId === lastIdRef.current) {
      return;
    }
    const arrived = lastIdRef.current !== undefined;
    lastIdRef.current = publicationId;
    // Measured after the replacement is laid out, so this cannot be decided while rendering.
    setOffer(arrived && !inView(headingRef.current) ? publicationId : null);
    setPlaced(publicationId);
  }, [publicationId, headingRef]);
  const offered = offer !== null && offer === publicationId;
  // A reader who scrolled there themselves needs no notice, and it would cover the text.
  useEffect(() => {
    const heading = headingRef.current;
    if (!offered || !heading) {
      return undefined;
    }
    // Also tells of a rotation or shrinking content. The second threshold is the heading wholly
    // in view, which is when a reader coming from below has reached its top.
    const observer = new IntersectionObserver(
      () => {
        if (inView(heading)) {
          setOffer(null);
        }
      },
      { threshold: [0, 1] },
    );
    observer.observe(heading);
    return () => {
      observer.disconnect();
    };
  }, [offered, headingRef]);
  return {
    settled:
      typeof publicationId === 'number' &&
      openedId !== undefined &&
      publicationId !== openedId,
    offered,
    reached: placed === publicationId && !offered,
    dismiss: () => {
      setOffer(null);
    },
  };
}
