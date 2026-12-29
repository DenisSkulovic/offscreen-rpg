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
import { StoryLists } from '../components/story-lists';
import { StoryNews } from '../components/story-news';
import { UnconfirmedStart } from '../components/unconfirmed-start';
import { useStoredStart, useTabStorageRead } from '../hooks/use-stored-start';
import { storyListOptions } from '../queries';

export function MyStoriesScreen({
  ownerTag,
  accountTag,
}: {
  ownerTag: string;
  accountTag: string;
}) {
  const stored = useStoredStart(accountTag);
  const unresolved = typeof stored === 'object' ? stored : null;
  return (
    <StoriesPage title="My stories">
      {unresolved && <UnconfirmedStart clientKey={unresolved.clientKey} />}
      <Stories ownerTag={ownerTag} mayBeEmpty={!unresolved} />
    </StoriesPage>
  );
}

function Stories({
  ownerTag,
  mayBeEmpty,
}: {
  ownerTag: string;
  /** No start of this tab may have made a story that the read does not have. */
  mayBeEmpty: boolean;
}) {
  const list = useInfiniteQuery(storyListOptions(ownerTag));
  const isStorageRead = useTabStorageRead();
  const listRef = useRef<HTMLDivElement>(null);
  const stories = list.data?.pages.flatMap((page) => page.items);
  // An earlier empty answer no longer proves that there is none once a later read failed.
  if (!stories || (stories.length === 0 && list.isRefetchError)) {
    return <StoriesUnread list={list} />;
  }
  if (stories.length === 0 && !list.hasNextPage) {
    return !mayBeEmpty ? null : (
      // The server cannot read the tab's storage: the room is kept, and nothing is claimed yet.
      <Empty className={isStorageRead ? undefined : 'invisible'}>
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
        <StoryLists ownerTag={ownerTag} stories={stories} />
      </div>
      <StoryNews stories={stories} />
      <NextPage
        read={list}
        label="Load more"
        failure="More stories could not be loaded. The list above is not complete."
        listRef={listRef}
      />
    </>
  );
}
