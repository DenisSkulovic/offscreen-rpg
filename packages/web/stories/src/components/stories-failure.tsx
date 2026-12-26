import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { ReadFailure } from '@offscreen/design-system';

export interface StoriesReadProps {
  list: Pick<UseInfiniteQueryResult, 'isError' | 'isFetching'> & {
    refetch: () => Promise<unknown>;
  };
}

/** Beside stories read before, which could not be refreshed (STW-1). */
export function StoriesFailure({ list }: StoriesReadProps) {
  return (
    <ReadFailure
      title="Your stories could not be refreshed."
      description="What you see may be out of date."
      onRetry={list.refetch}
      retrying={list.isFetching}
    />
  );
}
