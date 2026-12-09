'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  AlertDescription,
  Button,
  Skeleton,
} from '@offscreen/design-system';
import type { PlayerPhase, StoryView } from '@offscreen/story-play/schemas';
import { ArchiveLink } from '../components/archive-link';
import { ChoiceList } from '../components/choice-list';
import { OpeningCostReview } from '../components/opening-cost-review';
import { Passage } from '../components/passage';
import { RetryPanel } from '../components/retry-panel';
import { useStoryEvents } from '../live/use-story-events';
import { isStoryRefused, storyViewOptions } from '../queries';
import { type CommandNotice, useCommand } from '../use-command';

const PHASES: Record<PlayerPhase, string> = {
  preparing: 'Preparing the story.',
  writing: 'Writing.',
  researching: 'Researching.',
  awaiting_publication: 'Finishing the passage.',
  held: 'The story is waiting.',
  failed: 'Writing did not finish.',
  completed: '',
};

const NOTICES: Record<CommandNotice, string> = {
  cap_changed:
    'The maximum went up, so nothing was sent. Review the new amount and click again.',
  storage_unavailable:
    'This browser cannot keep a record of the request, so nothing was sent. Allow site storage and try again.',
  quote_unavailable: 'The cost could not be confirmed, so nothing was sent.',
  insufficient_allowance:
    'Your sponsored allowance is not enough for this. Nothing was started.',
  moved_on: 'The story moved on, so nothing was started.',
  quote_expired: 'The quoted maximum expired. Nothing was started.',
  refused: 'The request was refused. Nothing was started.',
  still_unknown:
    'It is not yet known whether your request was received. Do not repeat it; check again. A request that never arrived can be confirmed once its quote expires, within ten minutes.',
  not_admitted:
    'Your request was not accepted, so nothing was started. You can choose again.',
  not_recorded:
    'The story no longer allows that request. This is its current state.',
};

/** Only meaningful transitions: the text is unchanged between progress reads. */
function announcement(view: StoryView, hasNewPassage: boolean): string {
  if (hasNewPassage) {
    return 'A new passage is ready.';
  }
  if (view.phase === 'held' || view.phase === 'failed') {
    return PHASES[view.phase];
  }
  return view.activeOperation ? 'Your request was accepted.' : '';
}

export type NowScreenProps = {
  storyId: string;
  userId: string;
  ownerTag: string;
  /** The server-rendered read of the same story. */
  initial?: StoryView | undefined;
};

export function NowScreen({
  storyId,
  userId,
  ownerTag,
  initial,
}: NowScreenProps) {
  const client = useQueryClient();
  // A page restored by the router carries the snapshot it was first rendered with.
  const snapshot = isStoryRefused(client, ownerTag, storyId)
    ? undefined
    : initial;
  const story = useQuery(storyViewOptions(ownerTag, storyId, snapshot));
  const connection = useStoryEvents({ storyId, ownerTag });
  const command = useCommand({ storyId, userId, ownerTag });
  const view = story.data?.kind === 'story' ? story.data.view : undefined;
  const publication = view?.publication ?? null;
  const heading = useRef<HTMLHeadingElement>(null);

  // The passage first shown is already being read; a later one is offered once.
  const [readId, setReadId] = useState<string | null>();
  if (view && readId === undefined) {
    setReadId(publication?.id ?? null);
  }
  const hasNewPassage =
    publication !== null && readId !== undefined && publication.id !== readId;

  const receipt = view?.activeOperation?.operationId;
  const unresolved = command.pointer?.operationId;
  const { acknowledge } = command;
  useEffect(() => {
    if (receipt && receipt === unresolved && !command.sending) {
      acknowledge(receipt);
    }
  }, [receipt, unresolved, command.sending, acknowledge]);

  if (story.data?.kind === 'refused') {
    return (
      <main className="mx-auto max-w-prose p-4">
        <h1 className="text-xl font-semibold">This story is not available</h1>
        <Link href="/stories" className="underline">
          My stories
        </Link>
      </main>
    );
  }
  if (!view) {
    return (
      <main className="mx-auto max-w-prose p-4">
        {story.isError ? (
          <>
            <p>The story is unavailable right now.</p>
            <Button onClick={() => void story.refetch()}>Try again</Button>
          </>
        ) : (
          <div role="status" aria-label="Loading the story">
            <span className="sr-only">Loading the story</span>
            <Skeleton className="h-40 w-full" />
          </div>
        )}
      </main>
    );
  }

  const { actions, activeOperation } = view;
  const notice = command.notice && NOTICES[command.notice];
  return (
    <main className="mx-auto max-w-prose space-y-6 p-4">
      <header className="space-y-2">
        <h1 className="text-xl font-semibold break-words">{view.title}</h1>
        <nav aria-label="Story" className="flex gap-4">
          <Link href={`/stories/${storyId}/history`} className="underline">
            Journal
          </Link>
          <ArchiveLink
            storyId={storyId}
            ownerTag={ownerTag}
            publicationId={publication?.id ?? null}
          />
        </nav>
      </header>
      <p role="status" className="sr-only">
        {announcement(view, hasNewPassage)}
      </p>
      {story.isError && (
        <Alert>
          <AlertDescription>
            The story could not be refreshed. What you see may be out of date.{' '}
            <Button variant="link" onClick={() => void story.refetch()}>
              Refresh
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {hasNewPassage && (
        <Button
          onClick={() => {
            setReadId(publication.id);
            heading.current?.focus();
          }}
        >
          Read new passage
        </Button>
      )}
      {publication && (
        <Passage publication={publication} headingRef={heading} />
      )}
      {PHASES[view.phase] && <p>{PHASES[view.phase]}</p>}
      {connection === 'unavailable' && (
        <p>Live updates are unavailable. Progress may be out of date.</p>
      )}
      {activeOperation?.acceptedOptionLabel && (
        <p>You chose: {activeOperation.acceptedOptionLabel}</p>
      )}
      {notice && (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {command.unreadable && (
        <Alert>
          <AlertDescription>
            This tab cannot read its record of an earlier request, so nothing
            can be sent from it. Allow site storage, or close this tab and open
            the story in a new one.
          </AlertDescription>
        </Alert>
      )}
      {command.pointer && !command.sending && (
        <section aria-label="Unconfirmed request" className="space-y-2">
          <p>Your last request is not confirmed yet.</p>
          <Button disabled={command.checking} onClick={command.checkStatus}>
            Check status
          </Button>
        </section>
      )}
      {command.sending && <p>Sending your request…</p>}
      {publication && (
        <ChoiceList
          publication={publication}
          expectedPublicationId={actions.choose?.expectedPublicationId}
          command={command}
          storyId={storyId}
          ownerTag={ownerTag}
        />
      )}
      {actions.reviewOpeningCost && (
        <OpeningCostReview
          key={actions.reviewOpeningCost.expectedFoundationId}
          expectedFoundationId={actions.reviewOpeningCost.expectedFoundationId}
          command={command}
          storyId={storyId}
          ownerTag={ownerTag}
        />
      )}
      {actions.retry && (
        <RetryPanel
          expectedAttemptId={actions.retry.expectedAttemptId}
          command={command}
          storyId={storyId}
          ownerTag={ownerTag}
        />
      )}
    </main>
  );
}
