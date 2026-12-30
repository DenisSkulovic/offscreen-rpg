'use client';

import {
  FirstRead,
  Loading,
  PageHeader,
  ReadFailure,
  Skeleton,
  TextLink,
} from '@offscreen/design-system';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import Link from 'next/link';
import { useRef } from 'react';
import { CurrentStory } from '../components/current-story';
import { Stage } from '../components/stage';
import { type Command, useCommand } from '../hooks/use-command';
import { useNewFailure } from '../hooks/use-new-failure';
import { useNewPassage } from '../hooks/use-new-passage';
import { useStoryPrompt } from '../hooks/use-story-prompt';
import {
  type StreamConnection,
  useStoryEvents,
} from '../hooks/use-story-events';
import {
  type StorySnapshot,
  REFUSED,
  storyRefusalOptions,
  storyViewOptions,
} from '../queries';
import { announcement, OFFLINE_TEXT } from '../story-text';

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
  const prompt = useStoryPrompt({ ownerTag, storyId, view });

  return (
    <Stage
      look={view && { scene: view.passage?.scene, reached: reading.reached }}
    >
      <Announcements
        story={shown}
        command={command}
        connection={connection}
        isSettled={reading.settled}
      />
      <PageHeader title={titleOf(shown)} />
      {view && (
        <CurrentStory
          ownerTag={ownerTag}
          view={view}
          command={command}
          headingRef={headingRef}
          connection={connection}
          reading={reading}
          prompt={prompt}
        />
      )}
      <ReadState story={story} shown={shown} />
    </Stage>
  );
}

interface AnnouncementsProps {
  story: StorySnapshot | undefined;
  command: Command;
  connection: StreamConnection;
  isSettled: boolean;
}

/**
 * The screen's live regions, one each for the story and the request, the connection, and a failure
 * that was not there when the page was opened, so that none of them takes back what another says.
 */
function Announcements({
  story,
  command,
  connection,
  isSettled,
}: AnnouncementsProps) {
  const newFailure = useNewFailure(story);
  return (
    <>
      <p role="status" className="sr-only">
        {announcement(story, command, isSettled)}
      </p>
      <p role="status" className="sr-only">
        {connection === 'offline' && OFFLINE_TEXT}
      </p>
      <p role="status" className="sr-only">
        {newFailure && (
          // A new element for each failure, so two failures in the same words are both told.
          <span key={newFailure.count}>{newFailure.text}</span>
        )}
      </p>
    </>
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
