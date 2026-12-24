'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@offscreen/design-system';
import { NextPage } from '../components/next-page';
import { StoriesFailure } from '../components/stories-failure';
import { StoriesPage } from '../components/stories-page';
import { StoriesSkeleton } from '../components/stories-skeleton';
import { StoryList } from '../components/story-list';
import { storyListOptions } from '../queries';

export function MyStoriesScreen({ ownerTag }: { ownerTag: string }) {
  return (
    <StoriesPage ownerTag={ownerTag} title="My stories">
      <Stories ownerTag={ownerTag} />
    </StoriesPage>
  );
}

function Stories({ ownerTag }: { ownerTag: string }) {
  const list = useInfiniteQuery(storyListOptions(ownerTag));
  const listRef = useRef<HTMLDivElement>(null);
  const stories = list.data?.pages.flatMap((page) => page.items);
  // Failures first where there is no story: an earlier empty answer no longer proves there is none.
  if ((list.isLoadingError || list.isRefetchError) && !stories?.length) {
    return <StoriesFailure list={list} stale={false} />;
  }
  if (!stories) {
    return <StoriesSkeleton />;
  }
  if (stories.length === 0 && !list.hasNextPage) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No stories yet</EmptyTitle>
          <EmptyDescription>Stories you start appear here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <>
      {list.isRefetchError && <StoriesFailure list={list} stale />}
      <div
        ref={listRef}
        role="group"
        aria-label="All stories"
        tabIndex={-1}
        className="space-y-6"
      >
        <StoryList
          title="Your stories"
          stories={stories.filter(({ state }) => state !== 'being_started')}
        />
        <StoryList
          title="Stories being started"
          stories={stories.filter(({ state }) => state === 'being_started')}
        />
      </div>
      <NextPage
        read={list}
        label="Load more"
        failure="More stories could not be loaded. The list above is not complete."
        listRef={listRef}
      />
    </>
  );
}
