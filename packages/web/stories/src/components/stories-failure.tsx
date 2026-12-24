import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { ReadFailure } from '@offscreen/design-system';

interface StoriesFailureProps {
  list: Pick<UseInfiniteQueryResult, 'isFetching'> & {
    refetch: () => Promise<unknown>;
  };
  /** Stories read before stay on the page. */
  stale: boolean;
}

/** Stories that could not be read, which never means that there are none (STW-5, STW-8). */
export function StoriesFailure({ list, stale }: StoriesFailureProps) {
  return (
    <ReadFailure
      title={
        stale
          ? 'Your stories could not be refreshed.'
          : 'Your stories could not be loaded.'
      }
      description={
        stale
          ? 'What you see may be out of date.'
          : 'This does not mean you have none.'
      }
      onRetry={list.refetch}
      retrying={list.isFetching}
    />
  );
}
