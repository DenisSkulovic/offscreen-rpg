'use client';

import {
  FirstRead,
  Loading,
  NextPage,
  Page,
  PageHeader,
  ReadFailure,
  Skeleton,
  TextLink,
} from '@offscreen/design-system';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRef } from 'react';
import { JournalEntry } from '../components/journal-entry';
import { StoryNav } from '../components/story-nav';
import { useKeepJournalPlace } from '../hooks/use-keep-journal-place';
import { passagePagesOptions, storyRefusalOptions } from '../queries';

export interface JournalScreenProps {
  storyId: string;
  ownerTag: string;
}

/** The published passages of a story, newest first. */
export function JournalScreen(props: JournalScreenProps) {
  // Here the reader's place is the journal itself, no longer the passage read before.
  useKeepJournalPlace(props.ownerTag, props.storyId, null);
  return (
    <Page width="prose">
      <PageHeader title="Journal" />
      <StoryNav>
        <TextLink render={<Link href={`/stories/${props.storyId}`} />}>
          Back to the current passage
        </TextLink>
      </StoryNav>
      <Entries {...props} />
    </Page>
  );
}

function Entries({ storyId, ownerTag }: JournalScreenProps) {
  const pages = useInfiniteQuery(passagePagesOptions(ownerTag, storyId));
  const listRef = useRef<HTMLOListElement>(null);
  const refusal = useQuery(storyRefusalOptions(ownerTag, storyId));
  if (refusal.data) {
    return <ReadFailure title="This story is not available." />;
  }
  if (!pages.data) {
    return (
      <FirstRead
        failed={pages.isError}
        title="The journal could not be loaded."
        onRetry={pages.refetch}
        retrying={pages.isFetching}
      >
        <Loading label="Loading the journal">
          <Skeleton className="h-48 w-full" />
        </Loading>
      </FirstRead>
    );
  }
  const passages = pages.data.pages.flatMap((page) =>
    page.kind === 'page' ? page.items : [],
  );
  return (
    <>
      {passages.length === 0 && <p>There are no passages yet.</p>}
      <ol
        ref={listRef}
        tabIndex={-1}
        aria-label="Passages"
        className="space-y-8"
      >
        {passages.map((passage) => (
          <JournalEntry
            key={passage.number}
            storyId={storyId}
            passage={passage}
          />
        ))}
      </ol>
      <NextPage
        read={pages}
        label="Load older"
        failure="Older passages could not be loaded."
        listRef={listRef}
      />
      {pages.isRefetchError && (
        <ReadFailure
          title="The journal could not be refreshed."
          onRetry={pages.refetch}
          retrying={pages.isFetching}
        />
      )}
    </>
  );
}
