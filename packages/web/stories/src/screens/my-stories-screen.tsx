'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@offscreen/design-system';
import type { StoryPage } from '@offscreen/story-play/schemas';
import { ReadFailure } from '../components/read-failure';
import { StoriesPage } from '../components/stories-page';
import { StoriesSkeleton } from '../components/stories-skeleton';
import { MoreStories } from '../components/more-stories';
import { StoryList } from '../components/story-list';
import { storyListQueryOptions } from '../queries';
import { readAgain } from '../read-again';

/** `whole`: the last read succeeded and no page is left, so an empty list is proven. */
function sortStories(pages: StoryPage[] | undefined, whole: boolean) {
  const stories = pages?.flatMap((page) => page.items) ?? [];
  // The server reports which stories are still being started (STW-9).
  const started = stories.filter((story) => story.state !== 'being_started');
  const starting = stories.filter((story) => story.state === 'being_started');
  // Empty is claimed only by a successful read of the whole collection.
  const verifiedEmpty = pages !== undefined && whole && stories.length === 0;
  return { stories, started, starting, verifiedEmpty };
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
  const { stories, started, starting, verifiedEmpty } = sortStories(
    data?.pages,
    !isError && !hasNextPage,
  );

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
      <MoreStories
        hasMore={hasNextPage}
        failed={isFetchNextPageError}
        loading={isFetchingNextPage}
        busy={isFetching}
        onRetry={readAgain(() => fetchNextPage({ cancelRefetch: false }))}
        onMore={readAgain(() => fetchNextPage())}
      />
    </StoriesPage>
  );
}
