'use client';

import { useQuery } from '@tanstack/react-query';
import { useKeptDraft } from './use-kept-draft';
import { devCapabilitiesOptions, startOfferOptions } from '../queries';
import { startProblem } from '../refusals';
import {
  modeOf,
  outcomeInMode,
  refusesChosenWriter,
  refusesWriter,
  toStartRequest,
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
  // Nothing is sent before the server has said that the mode is offered (STW-34, STW-72).
  const ready = offer.data !== undefined;
  return {
    draft,
    change,
    offered,
    offer,
    ready,
    outcome: refusesWriter(last) ? null : said,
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
