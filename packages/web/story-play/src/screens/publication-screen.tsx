'use client';

import {
  Loading,
  PageHeader,
  FirstRead,
  ReadFailure,
  Skeleton,
  TextLink,
} from '@offscreen/design-system';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import Link from 'next/link';
import { journalAddress, readPassageNumber } from '../address';
import { InertOptions } from '../components/inert-options';
import { Passage } from '../components/passage';
import { PassageWays } from '../components/passage-ways';
import { Stage } from '../components/stage';
import { StoryNav } from '../components/story-nav';
import { useKeepJournalPlace } from '../hooks/use-keep-journal-place';
import {
  type PassageRead,
  passageOptions,
  storyRefusalOptions,
} from '../queries';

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
  const read = useQuery(passageOptions(ownerTag, storyId, number));
  const refusal = useQuery(storyRefusalOptions(ownerTag, storyId));
  const isRefused =
    number === null || Boolean(refusal.data) || read.data?.kind === 'refused';
  const passage =
    read.data?.kind === 'passage' && !isRefused ? read.data.passage : undefined;
  useKeepJournalPlace(ownerTag, storyId, passage?.number);
  return (
    <Stage look={passage && { scene: passage.scene, reached: true }}>
      <PageHeader title="Past passage" />
      <StoryNav>
        <TextLink render={<Link href={journalAddress(storyId, number)} />}>
          Journal
        </TextLink>
        <TextLink render={<Link href={`/stories/${storyId}`} />}>
          Back to the current passage
        </TextLink>
      </StoryNav>
      <PastPassage
        storyId={storyId}
        ownerTag={ownerTag}
        number={number}
        read={read}
        isRefused={isRefused}
      />
    </Stage>
  );
}

interface PastPassageProps {
  storyId: string;
  ownerTag: string;
  number: number | null;
  read: UseQueryResult<PassageRead>;
  isRefused: boolean;
}

function PastPassage({
  storyId,
  ownerTag,
  number,
  read,
  isRefused,
}: PastPassageProps) {
  if (isRefused) {
    return <ReadFailure title="This passage is not available." />;
  }
  if (read.data?.kind === 'passage') {
    const { passage } = read.data;
    return (
      <>
        <Passage
          passage={passage}
          asking={{ storyId, ownerTag, disabled: false }}
        />
        <InertOptions options={passage.options} />
        {passage.ends && <p>The story ended here.</p>}
        <PassageWays
          storyId={storyId}
          ownerTag={ownerTag}
          number={passage.number}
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
