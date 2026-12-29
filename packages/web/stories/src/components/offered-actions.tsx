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
      return (
        <RetryButton
          ownerTag={ownerTag}
          clientKey={clientKey}
          storyId={state.storyId}
          offered={toOfferedRetry(state.step)}
        />
      );
    case 'playable':
      return (
        <TextLink render={<Link href={storyHref(state.storyId)} />}>
          Open
        </TextLink>
      );
    case 'being_started':
    case 'being_set_up':
    case 'set_up':
    case 'setup_failed':
      return null;
  }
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
}: Pick<OfferedActionsProps, 'ownerTag' | 'clientKey'> & {
  storyId: string;
  offered: OfferedRetry | undefined;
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
      Retry the opening
    </ActionButton>
  );
}
