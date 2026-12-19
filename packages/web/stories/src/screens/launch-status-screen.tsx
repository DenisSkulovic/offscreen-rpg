'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { Button } from '@offscreen/design-system';
import type { StartState } from '@offscreen/story-play/renewal/schemas';
import { TEXT_LINK } from '../components/link-styles';
import { StoriesPage } from '../components/stories-page';
import { startStateOptions } from '../queries';
import { clearStartRecord } from '../use-start';

const ACTIVITY_LABEL: Record<string, string> = {
  orienting: 'getting oriented',
  researching: 'researching',
  reading: 'reading',
  drafting: 'drafting',
  revising: 'revising',
  submitting: 'finishing',
};

const ANNOUNCEMENT: Record<StartState['state'], string> = {
  not_found: 'This story was never started.',
  being_started: 'Your story is being written.',
  failed: 'The opening of your story failed.',
  held: 'The opening of your story is held.',
  playable: 'Your story is ready.',
};

/** The Storyteller's activity, only while the server reports the start as being written. */
function activityOf(state: StartState): string {
  return state.state === 'being_started' && state.step?.state === 'writing'
    ? ` The Storyteller is ${ACTIVITY_LABEL[state.step.activity] ?? 'working'}.`
    : '';
}

/** The polite announcement: only what the server reported, or that a read is under way. */
function announcementOf(state: StartState | undefined, checking: boolean) {
  if (!state) {
    return checking ? 'Checking whether your story started.' : '';
  }
  return `${ANNOUNCEMENT[state.state]}${activityOf(state)}`;
}

/** The actions the server offers for the reported state (STW-22 to STW-24). */
function Offered({ state }: Readonly<{ state: StartState }>) {
  switch (state.state) {
    case 'not_found':
      return (
        <div role="alert" className="space-y-2">
          <p>The server has no record of this start, so nothing was started.</p>
          <Link className={TEXT_LINK} href="/stories/new">
            Start again
          </Link>
        </div>
      );
    case 'failed':
      return (
        <Link className={TEXT_LINK} href={`/stories/${state.storyId}`}>
          Open the story to retry its opening
        </Link>
      );
    case 'playable':
      return (
        <Link className={TEXT_LINK} href={`/stories/${state.storyId}`}>
          Open
        </Link>
      );
    case 'being_started':
    case 'held':
      return null;
  }
}

export function LaunchStatusScreen({
  clientKey,
  ownerTag,
  renderFrame,
}: Readonly<{
  clientKey: string;
  ownerTag: string;
  /**
   * Lets the host put something around this screen. `storyId` is undefined until the
   * status names the story. Pass it from a client component only.
   */
  renderFrame?: (storyId: string | undefined, screen: ReactNode) => ReactNode;
}>) {
  const read = useQuery(startStateOptions(ownerTag, clientKey));
  const state = read.data;

  // Whatever the server answers resolves this tab's record of the start.
  const answered = state !== undefined;
  useEffect(() => {
    if (answered) {
      clearStartRecord(ownerTag, clientKey);
    }
  }, [answered, ownerTag, clientKey]);

  const screen = (
    <StoriesPage title="Starting your story">
      {/* One polite region whose text changes; an acknowledged start is not announced as started. */}
      <p role="status" className="text-lg">
        {announcementOf(state, read.isFetching)}
      </p>
      {state ? <Offered state={state} /> : null}
      {read.isError ? (
        <div role="alert" className="space-y-2">
          <p>
            {state
              ? 'This status may be out of date.'
              : 'We do not know yet whether this story started. Do not begin it again.'}
          </p>
        </div>
      ) : null}
      {read.isError || state?.state === 'held' ? (
        <Button
          type="button"
          disabled={read.isFetching}
          onClick={() => {
            read.refetch().catch(() => undefined);
          }}
        >
          Check status
        </Button>
      ) : null}
    </StoriesPage>
  );
  return renderFrame
    ? renderFrame(
        state && state.state !== 'not_found' ? state.storyId : undefined,
        screen,
      )
    : screen;
}
