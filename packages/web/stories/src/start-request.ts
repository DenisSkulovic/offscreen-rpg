import { premiseProblem } from './premise';
import type {
  LastStart,
  StartDraft,
  StartOutcome,
  StartRequest,
} from './start.types';
import { isEdited, type StorytellerChoice } from './storyteller-choice';

export const EMPTY_DRAFT: StartDraft = {
  premise: '',
  chosen: undefined,
  references: [],
  starter: undefined,
  drafts: {},
  scripted: false,
  inspect: false,
};

export const modeOf = ({ scripted }: StartDraft): StartRequest['mode'] =>
  scripted ? 'scripted' : 'live';

/** Null while there is nothing to start from: no prompt within its bound. */
export function toStartRequest(draft: StartDraft): StartRequest | null {
  const { premise, chosen, references, starter, inspect } = draft;
  if (premiseProblem(premise) !== null) {
    return null;
  }
  return {
    mode: modeOf(draft),
    prompt: premise,
    ...(chosen && toWriter(chosen)),
    ...(references.length > 0 && {
      references: references.map((r) => r.collectionId),
    }),
    ...(starter && { starter: starter.key }),
    ...(inspect && { inspect: true as const }),
  };
}

/** The chosen Storyteller, with its text only if edited (STW-47). */
function toWriter(chosen: StorytellerChoice) {
  const { profileId, headRevision } = chosen.profile;
  return {
    profile: { id: profileId, revision: headRevision },
    ...(isEdited(chosen) && { storytellerPrompt: chosen.prompt }),
  };
}

/** A Begin was refused for its Storyteller: the picker says so, not the form (STW-14). */
export const refusesWriter = (last: LastStart | null): boolean =>
  last !== null &&
  !last.resent &&
  typeof last.outcome === 'object' &&
  'refused' in last.outcome &&
  last.outcome.refused === 'profile_unavailable';

/** It is still the one chosen; choosing another corrects the problem. */
export const refusesChosenWriter = (
  last: LastStart | null,
  chosen: StorytellerChoice | undefined,
): boolean =>
  refusesWriter(last) && last?.profileId === chosen?.profile.profileId;

/** The start is known to exist; its status page is about to open. */
export const hasArrived = (
  outcome: LastStart['outcome'] | undefined,
): outcome is { arrived: string } =>
  typeof outcome === 'object' && 'arrived' in outcome;

/** Which start is on its way, if any; one that arrived stays so until its page opens. */
export function startUnderWay(
  last: LastStart | null,
): 'none' | 'first' | 'again' {
  if (last?.outcome !== 'sending' && !hasArrived(last?.outcome)) {
    return 'none';
  }
  return last.resent ? 'again' : 'first';
}

/**
 * What the last start says (STW-74). A refusal of a Begin speaks only for the mode it was sent in;
 * that of a start sent again speaks of the earlier start, whatever is chosen.
 */
export function outcomeInMode(
  last: LastStart | null,
  mode: StartRequest['mode'],
): StartOutcome | null {
  if (last === null || last.outcome === 'sending') {
    return null;
  }
  const { outcome, resent } = last;
  if (typeof outcome !== 'object' || !('refused' in outcome)) {
    return outcome;
  }
  return resent || last.mode === mode ? outcome : null;
}

/** A refusal that New Story already says above, for the offer, is not said again (STW-146). */
export const unsaidOutcome = (
  outcome: StartOutcome | null,
  saidAbove: string | null,
): StartOutcome | null =>
  typeof outcome === 'object' &&
  outcome &&
  'refused' in outcome &&
  outcome.refused === saidAbove
    ? null
    : outcome;
