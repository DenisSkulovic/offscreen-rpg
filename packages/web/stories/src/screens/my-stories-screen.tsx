'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import {
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@offscreen/design-system';
import type { StoryPage } from '@offscreen/story-play/schemas';
import { ReadFailure } from '../components/read-failure';
import { StoriesPage } from '../components/stories-page';
import { StoriesSkeleton } from '../components/stories-skeleton';
import { StoryRow } from '../components/story-row';
import { storyListQueryOptions } from '../queries';

export function MyStoriesScreen({
  ownerTag,
  initialPage,
}: Readonly<{ ownerTag: string; initialPage?: StoryPage | undefined }>) {
  const {
    data,
    isError,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    hasNextPage,
    fetchNextPage,
    refetch,
  } = useInfiniteQuery({
    ...storyListQueryOptions(ownerTag),
    ...(initialPage
      ? { initialData: { pages: [initialPage], pageParams: [undefined] } }
      : {}),
  });
  const stories = data?.pages.flatMap((page) => page.items) ?? [];
  // Empty is claimed only by a successful read of the whole collection.
  const verifiedEmpty =
    data !== undefined && !isError && !hasNextPage && stories.length === 0;

  return (
    <StoriesPage title="My Stories">
      {isError && !isFetchNextPageError ? (
        <ReadFailure
          title="Your stories are unavailable"
          description={
            stories.length > 0
              ? 'This list may be out of date.'
              : 'We could not read your stories. This does not mean you have none.'
          }
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : null}
      {data === undefined && !isError ? <StoriesSkeleton /> : null}
      {verifiedEmpty ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No stories yet</EmptyTitle>
            <EmptyDescription>Stories you start appear here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      {stories.length > 0 ? (
        <ul className="space-y-3">
          {stories.map((story) => (
            <li key={story.storyId}>
              <StoryRow story={story} />
            </li>
          ))}
        </ul>
      ) : null}
      {isFetchNextPageError ? (
        <ReadFailure
          title="More stories could not be loaded"
          description="The list above is not complete."
          onRetry={() => void fetchNextPage()}
          retrying={isFetchingNextPage}
        />
      ) : hasNextPage ? (
        <Button
          variant="outline"
          onClick={() => void fetchNextPage()}
          disabled={isFetching}
        >
          {isFetchingNextPage ? 'Loading more' : 'Load more'}
        </Button>
      ) : null}
    </StoriesPage>
  );
}
