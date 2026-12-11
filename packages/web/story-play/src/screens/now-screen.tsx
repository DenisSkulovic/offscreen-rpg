'use client';

import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type RefObject, useEffect, useRef, useSyncExternalStore } from 'react';
import { Button, Skeleton } from '@offscreen/design-system';
import type { StoryView } from '@offscreen/story-play/schemas';
import { ArchiveLink } from '../components/archive-link';
import { ChoiceList } from '../components/choice-list';
import { OpeningPanel } from '../components/opening-panel';
import { Passage } from '../components/passage';
import { RetryPanel } from '../components/retry-panel';
import { StoryAlerts } from '../components/story-alerts';
import { StoryProgress } from '../components/story-progress';
import {
  type StreamConnection,
  useStoryEvents,
} from '../live/use-story-events';
import { forgetOtherSessions } from '../command-record-key';
import { isStoryRefused, storyViewOptions } from '../queries';
import { politeText } from '../story-text';
import { type Command, useCommand } from '../use-command';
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
  const command = useCommand({ storyId, ownerTag });
  const view = story.data?.kind === 'story' ? story.data.view : undefined;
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

  const receipt = view?.activeOperation?.operationId;
  const unresolved = command.pointer?.operationId;
  const { acknowledge } = command;
  useEffect(() => {
    // The story's own receipt of the recorded command resolves it.
    if (receipt && receipt === unresolved && !command.sending) {
      acknowledge(receipt);
    }
  }, [receipt, unresolved, command.sending, acknowledge]);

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
              storyId={storyId}
              ownerTag={ownerTag}
              publicationId={view.publication?.id ?? null}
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
          view={view}
          storyId={storyId}
          ownerTag={ownerTag}
          command={command}
          headingRef={headingRef}
          connection={online ? connection : 'offline'}
          offered={passage.offered}
          onReadNew={() => {
            passage.dismiss();
            headingRef.current?.focus();
          }}
        />
      )}
      {story.isPending && <Skeleton aria-hidden className="h-40 w-full" />}
    </main>
  );
}

interface StoryProps {
  view: StoryView;
  storyId: string;
  ownerTag: string;
  command: Command;
  headingRef: RefObject<HTMLHeadingElement | null>;
  connection: StreamConnection | 'offline';
  offered: boolean;
  onReadNew: () => void;
}

function Story({
  view,
  storyId,
  ownerTag,
  command,
  headingRef,
  connection,
  offered,
  onReadNew,
}: StoryProps) {
  const { actions, publication } = view;
  const panel = { command, storyId, ownerTag };
  return (
    <>
      {publication && (
        <Passage publication={publication} headingRef={headingRef} />
      )}
      <StoryProgress view={view} command={command} connection={connection} />
      {publication && (
        <ChoiceList
          publication={publication}
          expectedPublicationId={actions.choose?.expectedPublicationId}
          {...panel}
        />
      )}
      {actions.reviewOpeningCost && (
        <OpeningPanel
          key={actions.reviewOpeningCost.expectedFoundationId}
          expectedFoundationId={actions.reviewOpeningCost.expectedFoundationId}
          {...panel}
        />
      )}
      {actions.retry && (
        <RetryPanel
          expectedAttemptId={actions.retry.expectedAttemptId}
          {...panel}
        />
      )}
      {offered && (
        <div className="sticky bottom-4">
          <Button onClick={onReadNew}>Read new passage</Button>
        </div>
      )}
    </>
  );
}
