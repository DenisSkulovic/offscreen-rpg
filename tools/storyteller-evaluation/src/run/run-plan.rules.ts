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
