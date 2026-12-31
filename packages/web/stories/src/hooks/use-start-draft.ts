'use client';

import { useQuery } from '@tanstack/react-query';
import { useKeptDraft } from './use-kept-draft';
import { devCapabilitiesOptions, startOfferOptions } from '../queries';
import { type OfferRefusal, startProblem } from '../refusals';
import {
  modeOf,
  outcomeInMode,
  refusesChosenWriter,
  refusesWriter,
  toStartRequest,
  unsaidOutcome,
} from '../start-request';
import type { LastStart } from '../start.types';
import { useRefusalLeftBehind } from './use-start';

/** What the form holds, what a developer is offered, and the start both make with the last one's answer. */
export function useStartDraft(
  ownerTag: string,
  accountTag: string,
  last: LastStart | null,
) {
  const { draft, change } = useKeptDraft(accountTag);
  const capabilities = useQuery(devCapabilitiesOptions(ownerTag));
  const liveOffer = useQuery(startOfferOptions(ownerTag, 'live'));
  // Answered only where the scripted mode is offered, which a release never does.
  const scriptedOffer = useQuery(startOfferOptions(ownerTag, 'scripted'));

  const offered = {
    inspect: capabilities.data?.inspect === true,
    scripted: scriptedOffer.data !== undefined,
  };
  const offer = draft.scripted ? scriptedOffer : liveOffer;
  // Before this form sends a start, a refusal left behind speaks (STW-77).
  const leftBehind = useRefusalLeftBehind(ownerTag);
  const said = outcomeInMode(last ?? leftBehind, modeOf(draft));
  const { ready, refusal } = readStartability(
    offer.data,
    draft.starter !== undefined,
  );
  return {
    draft,
    change,
    offered,
    offer,
    refusal,
    ready,
    outcome: refusesWriter(last) ? null : unsaidOutcome(said, refusal),
    /** Why the chosen Storyteller cannot write. */
    writerProblem: refusesChosenWriter(last, draft.chosen)
      ? startProblem(said)
      : null,
    request: ready
      ? toStartRequest({
          ...draft,
          inspect: offered.inspect && draft.inspect,
        })
      : null,
  };
}

/**
 * Nothing is sent before the server has said that a start is offered (STW-34, STW-72, STW-142). A
 * start with a prepared setup costs nothing, so a refusal for money or writing does not hold it
 * back (STW-154).
 */
function readStartability(
  offer: { refusal: OfferRefusal | null } | undefined,
  holdsSetup: boolean,
) {
  const refusal = holdsSetup ? null : (offer?.refusal ?? null);
  return { refusal, ready: offer !== undefined && refusal === null };
}
