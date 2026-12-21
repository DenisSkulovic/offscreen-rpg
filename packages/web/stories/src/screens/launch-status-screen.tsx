'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@offscreen/web-http';
import { useEffect, type ReactNode } from 'react';
import { Button } from '@offscreen/design-system';
import type { StartState } from '@offscreen/story-play/schemas';
import { TEXT_LINK } from '../components/link-styles';
import { StoriesPage } from '../components/stories-page';
import { postRetry, startStateKey, startStateOptions } from '../queries';
import { clearStartRecord, useStartRecord } from '../use-start';

const ACTIVITY_LABEL: Record<string, string> = {
  orienting: 'getting oriented',
  researching: 'researching',
  reading: 'reading',
  drafting: 'drafting',
  revising: 'revising',
  submitting: 'finishing',
};

const ANNOUNCEMENT: Record<StartState['state'], string> = {
  not_found: 'This start is not found yet.',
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

/** A check is offered while the read failed or the state can still change by itself. */
function offersCheck(state: StartState | undefined, failed: boolean) {
  return failed || state?.state === 'held' || state?.state === 'not_found';
}

/** The retry mutation: the start is read again after it, never the retry resent. */
function useRetryOpening(ownerTag: string, clientKey: string, storyId: string) {
  const client = useQueryClient();
  const retry = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (offered: { attemptId: string; maximum: string }) => {
      try {
        await postRetry(ownerTag, storyId, offered.attemptId, offered.maximum);
      } catch (error) {
        // The retry may have committed: the start is read again, never resent.
        if (
          !(error instanceof ApiError) ||
          error.code === 'outcome_uncertain'
        ) {
          return;
        }
        throw error;
      } finally {
        await client.invalidateQueries({
          queryKey: startStateKey(ownerTag, clientKey),
        });
      }
    },
  });
  return retry;
}

/** The retry of the opening step the server offers, sent with the maximum it reported (STW-24). */
function RetryOpening({
  ownerTag,
  clientKey,
  state,
}: Readonly<{
  ownerTag: string;
  clientKey: string;
  state: Exclude<StartState, { state: 'not_found' }>;
}>) {
  const retry = useRetryOpening(ownerTag, clientKey, state.storyId);
  const offered = state.step?.state === 'failed' ? state.step.retry : undefined;
  if (!offered) {
    return null;
  }
  const refused = retry.error instanceof ApiError ? retry.error : undefined;
  return (
    <div className="space-y-2">
      <Button
        type="button"
        disabled={retry.isPending}
        onClick={() => {
          retry.mutate(offered);
        }}
      >
        Retry the opening
      </Button>
      {refused ? (
        <p role="alert">
          {refused.code === 'maximum_changed'
            ? 'Something changed, so nothing was started. Retry the opening again.'
            : 'The retry was refused. Nothing was started.'}
        </p>
      ) : null}
    </div>
  );
}

/** The actions the server offers for the reported state (STW-22 to STW-24). */
function Offered({
  state,
  ownerTag,
  clientKey,
}: Readonly<{ state: StartState; ownerTag: string; clientKey: string }>) {
  // Only this tab's own record of the start can be sent again (STW-16).
  const recorded = useStartRecord(ownerTag)?.clientKey === clientKey;
  switch (state.state) {
    case 'not_found':
      return (
        <div role="alert" className="space-y-2">
          <p>
            The server has no record of this start yet. It may still arrive, or
            it may never have arrived. Do not begin a different story: check
            again, or send this same start again, which can start it only once.
          </p>
          {recorded ? (
            <Link className={TEXT_LINK} href="/stories/new">
              Send the same start again
            </Link>
          ) : null}
        </div>
      );
    case 'failed':
      return (
        <RetryOpening ownerTag={ownerTag} clientKey={clientKey} state={state} />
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

  // Only a read that finds the start resolves this tab's record of it (STW-19, STW-25).
  const found = state !== undefined && state.state !== 'not_found';
  useEffect(() => {
    if (found) {
      clearStartRecord(ownerTag, clientKey);
    }
  }, [found, ownerTag, clientKey]);

  const screen = (
    <StoriesPage title="Starting your story">
      {/* One polite region whose text changes; an acknowledged start is not announced as started. */}
      <p role="status" className="text-lg">
        {announcementOf(state, read.isFetching)}
      </p>
      {state ? (
        <Offered state={state} ownerTag={ownerTag} clientKey={clientKey} />
      ) : null}
      {read.isError ? (
        <div role="alert" className="space-y-2">
          <p>
            {state
              ? 'This status may be out of date.'
              : 'We do not know yet whether this story started. Do not begin it again.'}
          </p>
        </div>
      ) : null}
      {offersCheck(state, read.isError) ? (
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
