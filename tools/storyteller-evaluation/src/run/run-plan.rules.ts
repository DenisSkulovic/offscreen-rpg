import type { PlayableCase } from '../cases/case.types.js';

export type RunPlan =
  | {
      readonly kind: 'planned';
      readonly cases: readonly PlayableCase[];
      /** The names of the held-out cases that are not played (EVL-52). */
      readonly leftOut: readonly string[];
    }
  | { readonly kind: 'refused'; readonly refusals: readonly string[] };

/**
 * The cases that a run plays, of those held out or of those that are not: the named ones, or without
 * names all of them (EVL-39, EVL-50, EVL-57, EVL-63).
 */
export function planRun(
  cases: readonly PlayableCase[],
  names: readonly string[],
  heldOut: boolean,
): RunPlan {
  const pool = cases.filter(({ content }) => content.heldOut === heldOut);
  const otherKind = heldOut ? 'is not held out' : 'is held out';
  const refusals = names
    .filter((name) => !pool.some((one) => one.name === name))
    .map((name) =>
      cases.some((one) => one.name === name)
        ? `${name}: ${otherKind}`
        : `${name}: no case has this name`,
    );
  if (refusals.length > 0) {
    return { kind: 'refused', refusals };
  }
  const planned =
    names.length === 0 ? pool : pool.filter(({ name }) => names.includes(name));
  if (planned.length === 0) {
    return { kind: 'refused', refusals: ['no case to play'] };
  }
  const leftOut = cases
    .filter((one) => one.content.heldOut && !planned.includes(one))
    .map(({ name }) => name);
  return { kind: 'planned', cases: planned, leftOut };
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
