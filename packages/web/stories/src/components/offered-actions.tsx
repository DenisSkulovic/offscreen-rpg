'use client';

import Link from 'next/link';
import {
  ActionButton,
  Alert,
  AlertDescription,
  AlertTitle,
  TextLink,
} from '@offscreen/design-system';
import type { StartState, StepState } from '@offscreen/story-play/schemas';
import { NEW_STORY_HREF, storyHref } from '../address';
import { useRetryOpening } from '../hooks/use-retry-opening';
import { useStoredStart } from '../hooks/use-stored-start';
import type { OfferedRetry } from '../queries';
import { retryProblem } from '../refusals';

interface OfferedActionsProps {
  state: StartState;
  ownerTag: string;
  accountTag: string;
  clientKey: string;
}

/** The actions the server offers for the reported state (STW-22 to STW-25). */
export function OfferedActions({
  state,
  ownerTag,
  accountTag,
  clientKey,
}: OfferedActionsProps) {
  switch (state.state) {
    case 'not_found':
      return <NotFoundYet accountTag={accountTag} clientKey={clientKey} />;
    case 'failed':
    case 'setup_failed':
      return (
        <FailedStep state={state} ownerTag={ownerTag} clientKey={clientKey} />
      );
    case 'playable':
      return <StoryLink storyId={state.storyId} label="Open" />;
    case 'set_up':
      return <StoryLink storyId={state.storyId} label="Open the story" />;
    case 'being_started':
    case 'being_set_up':
      return null;
  }
}

function FailedStep({
  state,
  ownerTag,
  clientKey,
}: Pick<OfferedActionsProps, 'ownerTag' | 'clientKey'> & {
  state: Exclude<StartState, { state: 'not_found' }>;
}) {
  const offered = toOfferedRetry(state.step);
  // Without a retry, a setup is written anew on the story's page (STW-98).
  if (!offered && state.state === 'setup_failed') {
    return <StoryLink storyId={state.storyId} label="Open the story" />;
  }
  return (
    <RetryButton
      ownerTag={ownerTag}
      clientKey={clientKey}
      storyId={state.storyId}
      offered={offered}
      step={state.state === 'failed' ? 'opening' : 'setup'}
    />
  );
}

function StoryLink({ storyId, label }: { storyId: string; label: string }) {
  return (
    <TextLink render={<Link href={storyHref(storyId)} />}>{label}</TextLink>
  );
}

function NotFoundYet({
  accountTag,
  clientKey,
}: Pick<OfferedActionsProps, 'accountTag' | 'clientKey'>) {
  const stored = useStoredStart(accountTag);
  // Only this tab's own record of the start can be sent again (STW-16).
  const hasRecord =
    typeof stored === 'object' && stored.clientKey === clientKey;
  return (
    <Alert role="alert">
      <AlertTitle>The server has no record of this start yet.</AlertTitle>
      <AlertDescription>
        It may still arrive, or it may never have arrived. Do not begin a
        different story: check again
        {hasRecord &&
          ', or send this same start again, which can start it only once'}
        .
      </AlertDescription>
      {hasRecord && (
        <TextLink render={<Link href={NEW_STORY_HREF} />}>
          Go to New story to send the same start again
        </TextLink>
      )}
    </Alert>
  );
}

const toOfferedRetry = (step: StepState | undefined) =>
  step?.state === 'failed' ? step.retry : undefined;

function RetryButton({
  ownerTag,
  clientKey,
  storyId,
  offered,
  step,
}: Pick<OfferedActionsProps, 'ownerTag' | 'clientKey'> & {
  storyId: string;
  offered: OfferedRetry | undefined;
  step: 'setup' | 'opening';
}) {
  const { status, error, retry } = useRetryOpening(
    ownerTag,
    clientKey,
    storyId,
  );
  if (!offered) {
    return null;
  }
  return (
    <ActionButton
      status={status}
      pendingLabel="Sending your retry."
      failure={retryProblem(error)}
      onClick={() => {
        retry(offered);
      }}
    >
      Retry the {step}
    </ActionButton>
  );
}
