'use client';

import {
  Loading,
  Page,
  PageHeader,
  ReadFailure,
  Skeleton,
  TextLink,
} from '@offscreen/design-system';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRef } from 'react';
import { CurrentStory } from '../components/current-story';
import { useCommand } from '../hooks/use-command';
import { useNewPassage } from '../hooks/use-new-passage';
import { useStoryEvents } from '../hooks/use-story-events';
import {
  type StorySnapshot,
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
      {shown?.kind === 'refused' && (
        <TextLink render={<Link href="/stories" />}>My stories</TextLink>
      )}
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
      {!shown && story.isPending && (
        <Loading label="Loading the story">
          <Skeleton className="h-48 w-full" />
        </Loading>
      )}
      {shown?.kind !== 'refused' && story.isError && (
        <ReadFailure
          title={
            view
              ? 'The story could not be refreshed.'
              : 'The story could not be loaded.'
          }
          onRetry={story.refetch}
          retrying={story.isFetching}
        />
      )}
    </Page>
  );
}

const REFUSED = { kind: 'refused' } as const;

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
