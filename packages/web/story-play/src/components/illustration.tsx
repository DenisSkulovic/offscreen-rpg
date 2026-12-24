'use client';

import { Alert, AlertDescription, Button } from '@offscreen/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Passage } from '@offscreen/story-play/schemas';
import {
  illustrationImagePath,
  postIllustration,
} from '../illustration-request';
import { readAbortSignal } from '../abort-signal';
import { storyKeys } from '../story-keys';
import { noticeText } from '../story-text';
import { isDefinitive, refusalNotice } from '../refusals';

interface Where {
  storyId: string;
  ownerTag: string;
  passage: number;
}

export interface IllustrationProps {
  storyId: string;
  ownerTag: string;
  passage: number;
  /** The view's field; absent where the story's mode has no generator. */
  illustration: Passage['illustration'];
  disabled: boolean;
}

/** A refusal in the wording of a refused choice; any other answer proves nothing (SPW-47). */
function refusalText(error: unknown): string {
  // web-http refuses a malformed request before it sends one.
  if (error instanceof TypeError) {
    return 'The request could not be sent. Nothing was started.';
  }
  if (!isDefinitive(error)) {
    return 'It is not yet known whether your request was received. Asking again cannot illustrate the passage twice.';
  }
  return noticeText(refusalNotice(error), 'Ask again');
}

/** The passage's illustration or the quiet state of it; it never blocks reading or choosing (SPW-45). */
export function Illustration({
  illustration,
  disabled,
  ...where
}: IllustrationProps) {
  const [broken, setBroken] = useState(false);
  if (illustration?.state === 'shown') {
    return broken ? null : (
      <img
        src={illustrationImagePath(
          where.ownerTag,
          where.storyId,
          where.passage,
        )}
        width={illustration.width}
        height={illustration.height}
        alt={`Illustration of passage ${String(where.passage)}`}
        loading="lazy"
        className="h-auto max-w-full"
        onError={() => {
          setBroken(true);
        }}
      />
    );
  }
  if (illustration?.state === 'pending') {
    return (
      <p className="text-muted-foreground text-sm">Illustration pending</p>
    );
  }
  return illustration ? (
    <Offer
      {...where}
      failed={illustration.state === 'failed'}
      maximum={illustration.maximum}
      disabled={disabled}
    />
  ) : null;
}

/** Asking sends the reported maximum, never shown (SPW-47); asking again is offered after a failure. */
function Offer({
  storyId,
  ownerTag,
  passage,
  failed,
  maximum,
  disabled,
}: Where & { failed: boolean; maximum: string; disabled: boolean }) {
  const client = useQueryClient();
  const request = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (_: null, { meta }) => {
      try {
        await postIllustration(
          { ownerTag, storyId, passage },
          maximum,
          readAbortSignal(meta?.scope),
        );
      } finally {
        await Promise.all([
          client.invalidateQueries({
            queryKey: storyKeys.story(ownerTag, storyId),
          }),
          client.invalidateQueries({
            queryKey: storyKeys.passages(ownerTag, storyId),
          }),
        ]);
      }
    },
  });
  return (
    <div className="space-y-2">
      {failed && (
        <p className="text-muted-foreground text-sm">
          Illustration unavailable
        </p>
      )}
      <div className="flex flex-col items-start gap-1">
        <Button
          variant="outline"
          disabled={disabled || request.isPending}
          onClick={() => {
            request.mutate(null);
          }}
        >
          {failed
            ? 'Ask for the illustration again'
            : 'Illustrate this passage'}
        </Button>
      </div>
      {request.isError && (
        <Alert role="alert">
          <AlertDescription>{refusalText(request.error)}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
