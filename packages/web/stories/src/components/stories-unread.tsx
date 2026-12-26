import { FirstRead } from '@offscreen/design-system';
import type { StoriesReadProps } from './stories-failure';
import { StoriesSkeleton } from './stories-skeleton';

/** No story to show yet; a read that failed never means that there are none (STW-1, STW-8). */
export function StoriesUnread({ list }: StoriesReadProps) {
  return (
    <FirstRead
      failed={list.isError}
      title="Your stories could not be loaded."
      description="This does not mean you have none."
      onRetry={list.refetch}
      retrying={list.isFetching}
    >
      <StoriesSkeleton />
    </FirstRead>
  );
}
