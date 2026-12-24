'use client';

import Link from 'next/link';
import { Button } from '@offscreen/design-system';
import type { StartState } from '@offscreen/story-play/schemas';
import { isPreAdmissionRefusal } from '../refusals';
import { useRetryOpening } from '../use-retry-opening';
import { useStartRecord } from '../use-start-record';
import { TEXT_LINK } from './link.styles';

/** Only a refusal made before admission proves that the retry started nothing (STW-24). */
function retryProblem(error: unknown): string {
  if (!isPreAdmissionRefusal(error)) {
    return 'It is not yet known whether your retry was received. Retrying again cannot start it twice.';
  }
  return error.code === 'maximum_changed'
    ? 'Something changed, so nothing was started. Retry the opening again.'
    : 'The retry was refused. Nothing was started.';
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
      {retry.isError ? <p role="alert">{retryProblem(retry.error)}</p> : null}
    </div>
  );
}

/** The actions the server offers for the reported state (STW-22 to STW-24). */
export function OfferedActions({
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
      return null;
  }
}
