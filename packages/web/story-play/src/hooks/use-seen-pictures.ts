'use client';

import type { Passage } from '@offscreen/story-play/schemas';
import { useState } from 'react';

type Picture = NonNullable<Passage['pictures']>[number];

/** By place, a picture without one last; those of one place by their numbers (IL-33). */
function inTextOrder(a: Picture, b: Picture): number {
  const end = Number.MAX_SAFE_INTEGER;
  const apart = (a.place ?? end) - (b.place ?? end);
  return apart === 0 ? a.number - b.number : apart;
}

/**
 * The pictures that this passage has offered while it was on the screen, in the order of the text:
 * one that the story no longer gives stays, so that its open frame does (SPW-129).
 */
export function useSeenPictures({ number, pictures }: Passage) {
  const [seen, setSeen] = useState({ number, pictures, all: pictures ?? [] });
  if (seen.number !== number || seen.pictures !== pictures) {
    const given = pictures ?? [];
    const gone = (seen.number === number ? seen.all : []).filter((old) =>
      given.every((picture) => picture.number !== old.number),
    );
    const all = [...given, ...gone].sort(inTextOrder);
    setSeen({ number, pictures, all });
  }
  return seen.all.map((picture) => ({
    picture,
    isGone: !pictures?.some((given) => given.number === picture.number),
  }));
}
