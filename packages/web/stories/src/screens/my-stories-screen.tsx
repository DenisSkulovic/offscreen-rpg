'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import {
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@offscreen/design-system';
import type { StoryPage, StorySummary } from '@offscreen/story-play/schemas';
import { ReadFailure } from '../components/read-failure';
import { StoriesPage } from '../components/stories-page';
import { StoriesSkeleton } from '../components/stories-skeleton';
import { StoryRow } from '../components/story-row';
import { storyListQueryOptions } from '../queries';
import { readAgain } from '../read-again';

function StoryList({
  title,
  stories,
}: Readonly<{ title: string; stories: StorySummary[] }>) {
  if (stories.length === 0) {
    return null;
  }
  return (
    <section aria-label={title} className="space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      <ul className="space-y-3">
        {stories.map((story) => (
          <li key={story.storyId}>
            <StoryRow story={story} />
          </li>
        ))}
      </ul>
    </section>
  );
}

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
  // The server reports which stories are still being started (STW-9).
  const started = stories.filter((story) => story.state !== 'being_started');
  const starting = stories.filter((story) => story.state === 'being_started');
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
          onRetry={readAgain(() => refetch({ cancelRefetch: false }))}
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
      <StoryList title="Your stories" stories={started} />
      <StoryList title="Stories being started" stories={starting} />
      {isFetchNextPageError ? (
        <ReadFailure
          title="More stories could not be loaded"
          description="The list above is not complete."
          onRetry={readAgain(() => fetchNextPage({ cancelRefetch: false }))}
          retrying={isFetchingNextPage}
        />
      ) : null}
      {hasNextPage && !isFetchNextPageError ? (
        <Button
          variant="outline"
          onClick={readAgain(() => fetchNextPage())}
          disabled={isFetching}
        >
          {isFetchingNextPage ? 'Loading more' : 'Load more'}
        </Button>
      ) : null}
    </StoriesPage>
  );
}
