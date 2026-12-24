'use client';

import {
  FirstRead,
  Loading,
  Page,
  PageHeader,
  ReadFailure,
  Skeleton,
  TextLink,
} from '@offscreen/design-system';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import Link from 'next/link';
import { useRef } from 'react';
import { CurrentStory } from '../components/current-story';
import { useCommand } from '../hooks/use-command';
import { useNewPassage } from '../hooks/use-new-passage';
import { useStoryEvents } from '../hooks/use-story-events';
import {
  type StorySnapshot,
  REFUSED,
  storyRefusalOptions,
  storyViewOptions,
} from '../queries';
import { announcement } from '../story-text';

export interface NowScreenProps {
  storyId: string;
  ownerTag: string;
}

/** The current passage's page. */
export function NowScreen({ storyId, ownerTag }: NowScreenProps) {
  const story = useQuery(storyViewOptions(ownerTag, storyId));
  const connection = useStoryEvents({ storyId, ownerTag });
  const refusal = useQuery(storyRefusalOptions(ownerTag, storyId));
  const shown = refusal.data ? REFUSED : story.data;
  const view = shown?.kind === 'story' ? shown.view : undefined;
  const command = useCommand({ storyId, ownerTag, story: shown });
  const headingRef = useRef<HTMLHeadingElement>(null);
  const reading = useNewPassage(view, headingRef);

  return (
    <Page width="prose">
      <p role="status" className="sr-only">
        {announcement(shown, command, reading.settled)}
      </p>
      <PageHeader title={titleOf(shown)} />
      {view && (
        <CurrentStory
          ownerTag={ownerTag}
          view={view}
          command={command}
          headingRef={headingRef}
          connection={connection}
          reading={reading}
        />
      )}
      <ReadState story={story} shown={shown} />
    </Page>
  );
}

interface ReadStateProps {
  story: UseQueryResult<StorySnapshot>;
  shown: StorySnapshot | undefined;
}

/** What the read of the story leaves to say beside the story itself. */
function ReadState({ story, shown }: ReadStateProps) {
  if (shown?.kind === 'refused') {
    return <TextLink render={<Link href="/stories" />}>My stories</TextLink>;
  }
  if (shown) {
    return (
      story.isError && (
        <ReadFailure
          title="The story could not be refreshed."
          onRetry={story.refetch}
          retrying={story.isFetching}
        />
      )
    );
  }
  return (
    <FirstRead
      failed={story.isError}
      title="The story could not be loaded."
      onRetry={story.refetch}
      retrying={story.isFetching}
    >
      <Loading label="Loading the story">
        <Skeleton className="h-48 w-full" />
      </Loading>
    </FirstRead>
  );
}

function titleOf(story: StorySnapshot | undefined) {
  if (!story) {
    return 'Story';
  }
  return story.kind === 'refused' ? (
    'This story is not available'
  ) : (
    <span dir="auto">{story.view.title}</span>
  );
}
