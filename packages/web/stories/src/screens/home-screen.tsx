'use client';

import {
  type InfiniteData,
  useInfiniteQuery,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import { Alert, AlertDescription, AlertTitle } from '@offscreen/design-system';
import type { StoryPage } from '@offscreen/story-play/schemas';
import { HomeEntry } from '../components/home-entry';
import { StoriesFailure } from '../components/stories-failure';
import { StoriesPage } from '../components/stories-page';
import { StoriesUnread } from '../components/stories-unread';
import { StoryNews } from '../components/story-news';
import { UnconfirmedStart } from '../components/unconfirmed-start';
import { useRefusalLeftBehind } from '../hooks/use-start';
import { useStoredStart } from '../hooks/use-stored-start';
import { storyListOptions } from '../queries';
import { startProblem } from '../refusals';

export function HomeScreen({
  ownerTag,
  accountTag,
}: {
  ownerTag: string;
  accountTag: string;
}) {
  const list = useInfiniteQuery(storyListOptions(ownerTag));
  const stored = useStoredStart(accountTag);
  const refused = useRefusalLeftBehind(ownerTag);
  const hasUnresolvedStart = typeof stored === 'object';
  return (
    <StoriesPage title="Home">
      {refused && (
        <Alert role="alert" variant="destructive">
          <AlertTitle>Your last story was not started.</AlertTitle>
          <AlertDescription>{startProblem(refused.outcome)}</AlertDescription>
        </Alert>
      )}
      {hasUnresolvedStart && <UnconfirmedStart clientKey={stored.clientKey} />}
      <HomeStories list={list} hasUnresolvedStart={hasUnresolvedStart} />
    </StoriesPage>
  );
}

function HomeStories({
  list,
  hasUnresolvedStart,
}: {
  list: UseInfiniteQueryResult<InfiniteData<StoryPage>>;
  hasUnresolvedStart: boolean;
}) {
  const stories = list.data?.pages.flatMap((page) => page.items);
  // An earlier empty answer no longer proves that there is none once a later read failed.
  if (!stories || (stories.length === 0 && list.isRefetchError)) {
    return <StoriesUnread list={list} />;
  }
  return (
    <>
      {list.isRefetchError && <StoriesFailure list={list} />}
      {/* Over an unresolved start there is no Begin, but still the way into what there is. */}
      {(!hasUnresolvedStart || stories.length > 0 || list.hasNextPage) && (
        <HomeEntry stories={stories} hasMore={list.hasNextPage} />
      )}
      {stories.length > 0 && <StoryNews stories={stories} />}
    </>
  );
}
