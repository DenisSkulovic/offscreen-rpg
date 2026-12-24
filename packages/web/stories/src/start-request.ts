import { PREMISE_LIMIT } from './premise';
import type { StartOutcome, StartRequest } from './start.types';
import { isEdited, type StorytellerChoice } from './storyteller-choice';

/** What the form holds when Begin is pressed. */
interface Choices {
  mode: StartRequest['mode'];
  maximum: string | null;
  premise: string;
  chosen: StorytellerChoice | undefined;
  references: readonly { collectionId: string }[];
  inspect: boolean;
}

/** The chosen Storyteller, with its text only if edited (STW-47). */
function toWriter(chosen: StorytellerChoice) {
  const { profileId, headRevision } = chosen.profile;
  return {
    profile: { id: profileId, revision: headRevision },
    ...(isEdited(chosen) ? { storytellerPrompt: chosen.prompt } : {}),
  };
}

/** Null while there is nothing to agree to: no prompt within its bound, or no maximum. */
export function toStartRequest(choices: Choices): StartRequest | null {
  const { mode, maximum, premise, chosen, references, inspect } = choices;
  const fits = premise.trim().length > 0 && premise.length <= PREMISE_LIMIT;
  if (!fits || maximum === null) {
    return null;
  }
  return {
    mode,
    maximum,
    prompt: premise,
    ...(chosen ? toWriter(chosen) : {}),
    ...(references.length > 0
      ? { references: references.map((r) => r.collectionId) }
      : {}),
    ...(inspect ? { inspect: true as const } : {}),
  };
}

/**
 * What the last start says (STW-48). A refusal of a Begin speaks only for the mode it was sent in;
 * that of a start sent again speaks of the earlier start, whatever is chosen. Its maximum is for
 * its own mode only.
 */
export function lastStart(
  start: {
    outcome: StartOutcome | null;
    sentMode: StartRequest['mode'] | undefined;
    resent: boolean;
  },
  mode: StartRequest['mode'],
) {
  const { outcome } = start;
  if (typeof outcome !== 'object' || outcome === null) {
    return { outcome, maximum: undefined };
  }
  const sameMode = start.sentMode === mode;
  return {
    outcome: sameMode || start.resent ? outcome : null,
    maximum: sameMode ? outcome.maximum : undefined,
  };
}
