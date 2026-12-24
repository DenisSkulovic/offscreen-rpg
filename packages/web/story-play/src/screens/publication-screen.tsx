'use client';

import {
  Loading,
  Page,
  PageHeader,
  FirstRead,
  ReadFailure,
  Skeleton,
  TextLink,
} from '@offscreen/design-system';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { journalEntryId, readPassageNumber } from '../address';
import { Illustration } from '../components/illustration';
import { InertOptions } from '../components/inert-options';
import { Passage } from '../components/passage';
import { StoryNav } from '../components/story-nav';
import { passageOptions, storyRefusalOptions } from '../queries';

export interface PublicationScreenProps {
  storyId: string;
  /** The route parameter, unparsed. */
  sequence: string;
  ownerTag: string;
}

/** One past passage, as it was published. */
export function PublicationScreen({
  storyId,
  sequence,
  ownerTag,
}: PublicationScreenProps) {
  const number = readPassageNumber(sequence);
  // The journal keeps its place at the entry this page was opened from.
  const entry = number === null ? '' : `#${journalEntryId(number)}`;
  return (
    <Page width="prose">
      <PageHeader title="Past passage" />
      <StoryNav>
        <TextLink
          render={<Link href={`/stories/${storyId}/history${entry}`} />}
        >
          Journal
        </TextLink>
        <TextLink render={<Link href={`/stories/${storyId}`} />}>
          Back to the current passage
        </TextLink>
      </StoryNav>
      <PastPassage storyId={storyId} ownerTag={ownerTag} number={number} />
    </Page>
  );
}

interface PastPassageProps {
  storyId: string;
  ownerTag: string;
  number: number | null;
}

function PastPassage({ storyId, ownerTag, number }: PastPassageProps) {
  const read = useQuery(passageOptions(ownerTag, storyId, number));
  const refusal = useQuery(storyRefusalOptions(ownerTag, storyId));
  if (number === null || refusal.data || read.data?.kind === 'refused') {
    return <ReadFailure title="This passage is not available." />;
  }
  if (read.data) {
    const { passage } = read.data;
    return (
      <>
        <Passage passage={passage} />
        <InertOptions options={passage.options} />
        <Illustration
          storyId={storyId}
          ownerTag={ownerTag}
          passage={passage.number}
          illustration={passage.illustration}
          disabled={false}
        />
        {read.isError && (
          <ReadFailure
            title="The passage could not be refreshed."
            onRetry={read.refetch}
            retrying={read.isFetching}
          />
        )}
      </>
    );
  }
  return (
    <FirstRead
      key={number}
      failed={read.isError}
      title="The passage could not be loaded."
      onRetry={read.refetch}
      retrying={read.isFetching}
    >
      <Loading label="Loading the passage">
        <Skeleton className="h-48 w-full" />
      </Loading>
    </FirstRead>
  );
}
