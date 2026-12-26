'use client';

import { ActionButton } from '@offscreen/design-system';
import type { Passage } from '@offscreen/story-play/schemas';
import { useState } from 'react';
import { useIllustrationRequest } from '../hooks/use-illustration-request';
import { illustrationImagePath } from '../queries';
import { illustrationFailureText } from '../story-text';

interface IllustrationProps {
  storyId: string;
  ownerTag: string;
  passage: number;
  /** The view's field; absent where the story's mode has no generator. */
  illustration: Passage['illustration'];
  disabled: boolean;
}

/** The passage's illustration or the quiet state of it; it never blocks reading or choosing (SPW-45). */
export function Illustration({ illustration, ...where }: IllustrationProps) {
  switch (illustration?.state) {
    case undefined:
      return null;
    case 'shown':
      return <Picture {...where} {...illustration} />;
    case 'pending':
      return (
        <p className="text-sm text-muted-foreground">Illustration pending</p>
      );
    case 'none':
    case 'failed':
      return (
        <Offer
          {...where}
          hasFailed={illustration.state === 'failed'}
          maximum={illustration.maximum}
        />
      );
  }
}

type WhereProps = Omit<IllustrationProps, 'illustration'>;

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

/** Asking sends the reported maximum, never shown (SPW-14, SPW-74); asking again is offered after a failure. */
function Offer({
  disabled,
  hasFailed,
  maximum,
  ...where
}: WhereProps & { hasFailed: boolean; maximum: string }) {
  const { status, error, ask } = useIllustrationRequest(where);
  return (
    <div className="space-y-2">
      {hasFailed && (
        <p className="text-sm text-muted-foreground">
          Illustration unavailable
        </p>
      )}
      <ActionButton
        status={status}
        pendingLabel="Sending your request."
        failure={error && illustrationFailureText(error)}
        variant="outline"
        disabled={disabled}
        onClick={() => {
          ask(maximum);
        }}
      >
        {hasFailed
          ? 'Ask for the illustration again'
          : 'Illustrate this passage'}
      </ActionButton>
    </div>
  );
}
