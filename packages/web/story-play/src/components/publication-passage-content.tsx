'use client';

import { Button, Skeleton } from '@offscreen/design-system';
import type { Publication } from '@offscreen/story-play/schemas';
import type { ReactNode } from 'react';
import { PastPassage } from './past-passage';

/** Renders refusal, publication body, retry, or loading for the past-passage screen. */
export function PublicationPassageContent({
  refused,
  data,
  isError,
  onRetry,
}: Readonly<{
  refused: boolean;
  data:
    | { kind: 'publication'; publication: Publication }
    | { kind: 'refused' }
    | undefined;
  isError: boolean;
  onRetry: () => void;
}>): ReactNode {
  if (refused) {
    return <p>This passage is not available.</p>;
  }
  if (data?.kind === 'publication') {
    return <PastPassage publication={data.publication} />;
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
