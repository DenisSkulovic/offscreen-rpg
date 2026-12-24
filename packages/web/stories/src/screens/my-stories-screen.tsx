'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  NextPage,
} from '@offscreen/design-system';
import { StoriesFailure } from '../components/stories-failure';
import { StoriesPage } from '../components/stories-page';
import { StoriesUnread } from '../components/stories-unread';
import { StoryList } from '../components/story-list';
import { storyListOptions } from '../queries';

export function MyStoriesScreen({ ownerTag }: { ownerTag: string }) {
  return (
    <StoriesPage title="My stories">
      <Stories ownerTag={ownerTag} />
    </StoriesPage>
  );
}

function Stories({ ownerTag }: { ownerTag: string }) {
  const list = useInfiniteQuery(storyListOptions(ownerTag));
  const listRef = useRef<HTMLDivElement>(null);
  const stories = list.data?.pages.flatMap((page) => page.items);
  // An earlier empty answer no longer proves that there is none once a later read failed.
  if (!stories || (stories.length === 0 && list.isRefetchError)) {
    return <StoriesUnread list={list} />;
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
      {list.isRefetchError && <StoriesFailure list={list} />}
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
