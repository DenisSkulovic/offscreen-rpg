// What each command before the story begins may do, and when a decision is open (SP-364 to
// SP-369, SP-379). A command sent again is recognized before anything can refuse it (SP-273).

import type { SetupPrompts } from '../story/story-play.types.js';

/** The reasons that only these commands, or these first, are refused with, in SP-379's order. */
interface Refused {
  readonly kind: 'refused';
  readonly refused: 'out_of_date' | 'being_written' | 'decision_open';
}

interface Repeated {
  readonly kind: 'repeated';
  readonly stepId: string;
}

interface Story {
  readonly begun: boolean;
  /** Whether a setup of the story is being written. */
  readonly beingWritten: boolean;
}

/** `stale` when what the command names is no longer the latest, or the story has begun. */
function findRefusal(
  stale: boolean,
  beingWritten: boolean,
): Refused | undefined {
  if (stale) {
    return { kind: 'refused', refused: 'out_of_date' };
  }
  return beingWritten
    ? { kind: 'refused', refused: 'being_written' }
    : undefined;
}

/** SP-366: the current prompt differs from the text written for and from the text kept for. */
export const isDecisionOpen = ({
  current,
  written,
  kept,
}: SetupPrompts): boolean =>
  written !== undefined &&
  current.prompt !== written.prompt &&
  current.prompt !== kept?.prompt;

/** The revision of the Story Prompt that a paid command names, and the current one. */
interface Revisions {
  readonly revision: number;
  readonly current: number;
}

/**
 * `named` is the number of the setup step the command names, none if the story has no such step;
 * `successor` is the step that followed it.
 */
export function decideAnotherSetup({
  named,
  successor,
  revision,
  current,
  begun,
  beingWritten,
}: Story &
  Revisions & {
    readonly named: number | undefined;
    readonly successor: string | undefined;
  }): Repeated | Refused | { readonly kind: 'admit' } {
  if (successor !== undefined) {
    return { kind: 'repeated', stepId: successor };
  }
  const stale = begun || named === undefined || revision !== current;
  return findRefusal(stale, beingWritten) ?? { kind: 'admit' };
}

/** `same` when the current Story Prompt has this text already; `named` and `current` are revisions. */
export function decidePromptChange({
  same,
  named,
  current,
  begun,
  beingWritten,
}: Story & {
  readonly same: boolean;
  readonly named: number;
  readonly current: number;
}): Refused | { readonly kind: 'repeated' | 'save' } {
  if (same) {
    return { kind: 'repeated' };
  }
  return (
    findRefusal(begun || named !== current, beingWritten) ?? { kind: 'save' }
  );
}

/**
 * `keptFor` is the revision the named setup is kept for, `latest` the number of the current setup
 * and `current` the current revision. With no decision open there is nothing to close (SP-367).
 */
export function decideKeep({
  setup,
  revision,
  keptFor,
  latest,
  current,
  begun,
  beingWritten,
  decisionOpen,
}: Story & {
  readonly setup: number;
  readonly revision: number;
  readonly keptFor: number | null | undefined;
  readonly latest: number | undefined;
  readonly current: number;
  readonly decisionOpen: boolean;
}): Refused | { readonly kind: 'kept' | 'keep' } {
  if (keptFor === revision) {
    return { kind: 'kept' };
  }
  const stale = begun || setup !== latest || revision !== current;
  return (
    findRefusal(stale, beingWritten) ?? {
      kind: decisionOpen ? 'keep' : 'kept',
    }
  );
}

/**
 * `opening` is the story's opening step, once it has begun; `latest` the number of the current
 * setup, which is the one the opening was made from.
 */
export function decideFirstPassage({
  opening,
  setup,
  latest,
  revision,
  current,
  beingWritten,
  decisionOpen,
}: Revisions & {
  readonly opening: string | undefined;
  readonly setup: number;
  readonly latest: number | undefined;
  readonly beingWritten: boolean;
  readonly decisionOpen: boolean;
}): Repeated | Refused | { readonly kind: 'admit' } {
  if (opening !== undefined && setup === latest) {
    return { kind: 'repeated', stepId: opening };
  }
  const stale =
    opening !== undefined || setup !== latest || revision !== current;
  const refusal = findRefusal(stale, beingWritten);
  if (refusal !== undefined) {
    return refusal;
  }
  return decisionOpen
    ? { kind: 'refused', refused: 'decision_open' }
    : { kind: 'admit' };
}
