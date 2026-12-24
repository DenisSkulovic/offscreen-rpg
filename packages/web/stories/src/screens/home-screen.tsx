'use client';

import {
  type InfiniteData,
  useInfiniteQuery,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import Link from 'next/link';
import { TextLink } from '@offscreen/design-system';
import type { StoryPage } from '@offscreen/story-play/schemas';
import { launchStatusHref } from '../address';
import { HomeEntry } from '../components/home-entry';
import { StoriesFailure } from '../components/stories-failure';
import { StoriesPage } from '../components/stories-page';
import { StoriesSkeleton } from '../components/stories-skeleton';
import { useStoredStart } from '../hooks/use-stored-start';
import { storyListOptions } from '../queries';

export function HomeScreen({ ownerTag }: { ownerTag: string }) {
  const list = useInfiniteQuery(storyListOptions(ownerTag));
  const stored = useStoredStart(ownerTag);
  const hasUnresolvedStart = typeof stored === 'object';
  return (
    <StoriesPage ownerTag={ownerTag} title="Home">
      {hasUnresolvedStart && (
        <p>
          A story you started in this tab is not confirmed yet.{' '}
          <TextLink render={<Link href={launchStatusHref(stored.clientKey)} />}>
            Check status
          </TextLink>
        </p>
      )}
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
  // Failures first where there is no story: an earlier empty answer no longer proves there is none.
  if ((list.isLoadingError || list.isRefetchError) && !stories?.length) {
    return <StoriesFailure list={list} stale={false} />;
  }
  if (!stories) {
    return <StoriesSkeleton />;
  }
  return (
    <>
      {list.isRefetchError && <StoriesFailure list={list} stale />}
      {!hasUnresolvedStart && (
        <HomeEntry stories={stories} hasMore={list.hasNextPage} />
      )}
    </>
  );
}
