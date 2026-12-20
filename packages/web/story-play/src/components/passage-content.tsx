'use client';

import { Button, Skeleton } from '@offscreen/design-system';
import type { Passage } from '@offscreen/story-play/schemas';
import type { ReactNode } from 'react';
import { PastPassage } from './past-passage';

/** Renders refusal, passage body, retry, or loading for the past-passage screen. */
export function PassageContent({
  storyId,
  ownerTag,
  refused,
  data,
  isError,
  onRetry,
}: Readonly<{
  storyId: string;
  ownerTag: string;
  refused: boolean;
  data: { kind: 'passage'; passage: Passage } | { kind: 'refused' } | undefined;
  isError: boolean;
  onRetry: () => void;
}>): ReactNode {
  if (refused) {
    return <p>This passage is not available.</p>;
  }
  if (data?.kind === 'passage') {
    return (
      <PastPassage
        storyId={storyId}
        ownerTag={ownerTag}
        passage={data.passage}
      />
    );
  }
  if (isError) {
    return (
      <div>
        <p>The passage is unavailable right now.</p>
        <Button
          onClick={() => {
            onRetry();
          }}
        >
          Try again
        </Button>
      </div>
    );
  }
  return (
    <div role="status" aria-label="Loading the passage">
      <span className="sr-only">Loading the passage</span>
      <Skeleton className="h-40 w-full" />
    </div>
  );
}
