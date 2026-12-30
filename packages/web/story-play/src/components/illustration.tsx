'use client';

import type { Passage } from '@offscreen/story-play/schemas';
import { useState } from 'react';
import { illustrationImagePath } from '../illustration-requests';

interface IllustrationProps {
  storyId: string;
  ownerTag: string;
  passage: number;
  /** The view's field; absent where the story's mode has no generator. */
  illustration: Passage['illustration'];
}

/** The passage's illustration or the quiet state of it; it never blocks reading or choosing (SPW-45). */
export function Illustration({ illustration, ...where }: IllustrationProps) {
  switch (illustration?.state) {
    case undefined:
      return null;
    case 'shown':
      return <Picture {...where} {...illustration} />;
    case 'pending':
      return <Note>Illustration pending</Note>;
    case 'failed':
      return <Note>Illustration unavailable</Note>;
    // A server of the release before can still say that there is none; nothing is asked (SPW-128).
    case 'none':
      return null;
  }
}

type WhereProps = Omit<IllustrationProps, 'illustration'>;

function Note({ children }: { children: string }) {
  return (
    <p data-scenery className="text-sm text-muted-foreground">
      {children}
    </p>
  );
}

/** One that cannot be loaded is hidden without a message. */
function Picture({
  storyId,
  ownerTag,
  passage,
  width,
  height,
}: WhereProps & { width: number; height: number }) {
  const [isBroken, setIsBroken] = useState(false);
  return isBroken ? null : (
    <img
      data-scenery
      src={illustrationImagePath(ownerTag, storyId, passage)}
      width={width}
      height={height}
      alt={`Illustration of passage ${String(passage)}`}
      loading="lazy"
      className="h-auto max-w-full"
      onError={() => {
        setIsBroken(true);
      }}
    />
  );
}
