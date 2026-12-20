'use client';

import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type RefObject, useEffect, useRef, useSyncExternalStore } from 'react';
import { Button, Skeleton } from '@offscreen/design-system';
import { ArchiveLink } from '../components/archive-link';
import { ChoiceList } from '../components/choice-list';
import { ContinuationPanel } from '../components/continuation-panel';
import { Illustration } from '../components/illustration';
import { Passage } from '../components/passage';
import { StoryAlerts } from '../components/story-alerts';
import { StoryProgress } from '../components/story-progress';
import {
  type StreamConnection,
  useStoryEvents,
} from '../live/use-story-events';
import { forgetOtherSessions } from '../command-record-key';
import { isStoryRefused, storyViewOptions } from '../queries';
import { blockedText, politeText } from '../story-text';
import { type Command, useCommand } from '../use-command';
import type { StoryView } from '@offscreen/story-play/schemas';
import { useNewPassage } from './use-new-passage';

const subscribeOnline = (listener: () => void) =>
  onlineManager.subscribe(listener);

export interface NowScreenProps {
  storyId: string;
  ownerTag: string;
  /** The server-rendered read of the same story. */
  initial?: StoryView | undefined;
}

export function NowScreen({ storyId, ownerTag, initial }: NowScreenProps) {
  const client = useQueryClient();
  // A page restored by the router carries the snapshot it was first rendered with.
  const snapshot = isStoryRefused(client, ownerTag, storyId)
    ? undefined
    : initial;
  const story = useQuery(storyViewOptions(ownerTag, storyId, snapshot));
  const connection = useStoryEvents({ storyId, ownerTag });
  const view = story.data?.kind === 'story' ? story.data.view : undefined;
  const command = useCommand({ storyId, ownerTag, view });
  const headingRef = useRef<HTMLHeadingElement>(null);
  const passage = useNewPassage(view, headingRef);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => onlineManager.isOnline(),
    () => true,
  );
  // A "Try again" during a read joins it instead of restarting it.
  const retry = () => {
    story.refetch({ cancelRefetch: false }).catch(() => undefined);
  };

  useEffect(() => {
    forgetOtherSessions(ownerTag);
  }, [ownerTag]);

  let polite = story.isPending ? 'Loading the story.' : '';
  if (story.data?.kind === 'refused') {
    polite = 'This story is not available.';
  } else if (view) {
    polite = politeText(view, command, passage.settled);
  }

  return (
    <main className="mx-auto max-w-prose space-y-6 p-4">
      <p role="status" className="sr-only">
        {polite}
      </p>
      {view && (
        <header className="space-y-2">
          <h1 className="text-xl font-semibold break-words">{view.title}</h1>
          <nav aria-label="Story" className="flex gap-4">
            <Link href={`/stories/${storyId}/history`} className="underline">
              Journal
            </Link>
            <ArchiveLink
              storyId={view.storyId}
              ownerTag={ownerTag}
              passage={view.passage?.number ?? null}
            />
          </nav>
        </header>
      )}
      {/* One persistent region: alerts are announced when its content changes. */}
      <div role="alert" className="space-y-2 empty:hidden">
        {story.data?.kind !== 'refused' && (
          <StoryAlerts
            view={view}
            command={command}
            failed={story.isError}
            onRetry={retry}
          />
        )}
      </div>
      {story.data?.kind === 'refused' && (
        <>
          <h1 className="text-xl font-semibold">This story is not available</h1>
          <Link href="/stories" className="underline">
            My stories
          </Link>
        </>
      )}
      {view && (
        <Story
          ownerTag={ownerTag}
          view={view}
          command={command}
          headingRef={headingRef}
          connection={online ? connection : 'offline'}
          reading={passage}
        />
      )}
      {story.isPending && <Skeleton aria-hidden className="h-40 w-full" />}
    </main>
  );
}

interface StoryProps {
  ownerTag: string;
  view: StoryView;
  command: Command;
  headingRef: RefObject<HTMLHeadingElement | null>;
  connection: StreamConnection | 'offline';
  reading: ReturnType<typeof useNewPassage>;
}

function Story({
  ownerTag,
  view,
  command,
  headingRef,
  connection,
  reading,
}: StoryProps) {
  const { passage, continuation, next } = view;
  return (
    <>
      {passage && (
        <Passage
          passage={passage}
          headingRef={headingRef}
          illustration={
            <Illustration
              storyId={view.storyId}
              ownerTag={ownerTag}
              passage={passage.number}
              illustration={passage.illustration}
              disabled={command.blocked}
            />
          }
        />
      )}
      <StoryProgress command={command} connection={connection} />
      {continuation && (
        <ContinuationPanel step={continuation} command={command} />
      )}
      {next?.blocked && <p>{blockedText(next.blocked)}</p>}
      <ChoiceList view={view} command={command} />
      {reading.offered && (
        <div className="sticky bottom-4">
          <Button
            onClick={() => {
              reading.dismiss();
              headingRef.current?.focus();
            }}
          >
            Read new passage
          </Button>
        </div>
      )}
    </>
  );
}
