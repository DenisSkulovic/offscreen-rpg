import type { PlayableCase } from '../cases/case.types.js';

export type RunPlan =
  | { readonly kind: 'planned'; readonly cases: readonly PlayableCase[] }
  | { readonly kind: 'refused'; readonly refusals: readonly string[] };

/** The cases that a run plays: those named, or every one that is not held out (EVL-39, EVL-50, EVL-57). */
export function planRun(
  cases: readonly PlayableCase[],
  names: readonly string[],
): RunPlan {
  const open = cases.filter(({ content }) => !content.heldOut);
  const refusals = names
    .filter((name) => !open.some((one) => one.name === name))
    .map((name) =>
      cases.some((one) => one.name === name)
        ? `${name}: is held out`
        : `${name}: no case has this name`,
    );
  if (refusals.length > 0) {
    return { kind: 'refused', refusals };
  }
  const planned =
    names.length === 0 ? open : open.filter(({ name }) => names.includes(name));
  return planned.length === 0
    ? { kind: 'refused', refusals: ['no case to play'] }
    : { kind: 'planned', cases: planned };
}

/** EVL-49: a run plans this many trials of each case, unless an option says otherwise. */
export const TRIALS = 3;

/** Whether there is exactly one result for each planned case and trial (EVL-29). */
export function isComplete(
  { cases, trials }: { cases: readonly string[]; trials: number },
  results: readonly {
    readonly played: PlayableCase;
    readonly trial: number;
  }[],
): boolean {
  return cases.every((name) =>
    Array.from({ length: trials }, (_, at) => at + 1).every(
      (trial) =>
        results.filter(
          (result) => result.played.name === name && result.trial === trial,
        ).length === 1,
    ),
  );
}

/** Whether only a part was asked for (EVL-35). */
export function isPartial(names: readonly string[], trials: number): boolean {
  return names.length > 0 || trials < TRIALS;
}
