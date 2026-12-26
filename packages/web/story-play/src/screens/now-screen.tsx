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
import { useRef, useState } from 'react';
import { CurrentStory } from '../components/current-story';
import { type Command, useCommand } from '../hooks/use-command';
import { useNewPassage } from '../hooks/use-new-passage';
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
import { announcement, OFFLINE_TEXT, stepText } from '../story-text';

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
        />
      )}
      <ReadState story={story} shown={shown} />
    </Page>
  );
}

interface AnnouncementsProps {
  story: StorySnapshot | undefined;
  command: Command;
  connection: StreamConnection;
  isSettled: boolean;
}

/**
 * What there is to say: the story and the request, a lost connection, and a failure that was not
 * there when the page was opened.
 */
function Announcements({
  story,
  command,
  connection,
  isSettled,
}: AnnouncementsProps) {
  const failed = failureOf(story);
  const attempt = failed?.retry.attemptId ?? '';
  const [openedOn, setOpenedOn] = useState<string>();
  if (story?.kind === 'story' && openedOn === undefined) {
    setOpenedOn(attempt);
  }
  const request = announcement(story, command, isSettled);
  const lost = connection === 'offline' ? OFFLINE_TEXT : '';
  const isNewFailure = openedOn !== undefined && attempt !== openedOn;
  return (
    <LiveRegion
      sources={[
        { key: request, words: request },
        { key: lost, words: lost },
        // Told apart by its attempt, so two failures in the same words are two.
        failed && isNewFailure
          ? { key: attempt, words: stepText(failed) }
          : { key: '', words: '' },
      ]}
    />
  );
}

function failureOf(story: StorySnapshot | undefined) {
  const step = story?.kind === 'story' ? story.view.continuation : null;
  return step?.state === 'failed' ? step : undefined;
}

/**
 * The screen's one live region. It says what changed last, the later source where several changed
 * at once, so nothing is said again because something else came and went.
 */
function LiveRegion({
  sources,
}: {
  sources: { key: string; words: string }[];
}) {
  const [heard, setHeard] = useState(() => ({
    keys: sources.map(() => ''),
    said: '',
  }));
  const changed = sources.filter(({ key }, index) => key !== heard.keys[index]);
  if (changed.length > 0) {
    setHeard({
      keys: sources.map(({ key }) => key),
      said: changed.findLast(({ words }) => words)?.words ?? '',
    });
  }
  return (
    <p role="status" className="sr-only">
      {heard.said}
    </p>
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
