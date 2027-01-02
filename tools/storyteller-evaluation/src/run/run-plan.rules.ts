import type { PlayableCase } from '../cases/case.types.js';

export type RunPlan =
  | {
      readonly kind: 'planned';
      readonly cases: readonly PlayableCase[];
      /** The names of the held-out cases that are not played (EVL-52). */
      readonly leftOut: readonly string[];
      /** The names of the cases that a replay has no recording for (EVL-79). */
      readonly unrecorded: readonly string[];
    }
  | { readonly kind: 'refused'; readonly refusals: readonly string[] };

/**
 * The cases that a run plays, of those held out or of those that are not: the named ones, or without
 * names all of them (EVL-39, EVL-50, EVL-57, EVL-63). A replay plays those with a recording (EVL-79).
 */
export function planRun(
  cases: readonly PlayableCase[],
  names: readonly string[],
  heldOut: boolean,
  replay = false,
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
  const asked =
    names.length === 0 ? pool : pool.filter(({ name }) => names.includes(name));
  const planned = replay
    ? asked.filter(({ recordings }) => recordings.length > 0)
    : asked;
  const unrecorded = asked
    .filter((one) => !planned.includes(one))
    .map(({ name }) => name);
  if (names.length > 0 && unrecorded.length > 0) {
    return {
      kind: 'refused',
      refusals: unrecorded.map((name) => `${name}: has no recording`),
    };
  }
  if (planned.length === 0) {
    return { kind: 'refused', refusals: ['no case to play'] };
  }
  const leftOut = cases
    .filter((one) => one.content.heldOut && !asked.includes(one))
    .map(({ name }) => name);
  return { kind: 'planned', cases: planned, leftOut, unrecorded };
}

/** EVL-49: a run plans this many trials of each case, unless an option says otherwise. */
export const TRIALS = 3;

/** One planned trial of a case. */
export interface Turn {
  readonly played: PlayableCase;
  /** Counted from 1. */
  readonly trial: number;
  /** The recorded answers that a replay gives. */
  readonly answers?: readonly unknown[];
}

/** The trials of a case: so many from 1, or for a replay those that are recorded (EVL-49, EVL-78). */
export function listTurns(
  played: PlayableCase,
  trials: number,
  replay: boolean,
): Turn[] {
  return replay
    ? played.recordings.map((recording) => ({ played, ...recording }))
    : Array.from({ length: trials }, (_, at) => ({ played, trial: at + 1 }));
}

/** Whether there is exactly one result for each planned trial (EVL-29). */
export function isComplete(
  turns: readonly Turn[],
  results: readonly Pick<Turn, 'played' | 'trial'>[],
): boolean {
  return turns.every(
    ({ played, trial }) =>
      results.filter(
        (result) =>
          result.played.name === played.name && result.trial === trial,
      ).length === 1,
  );
}

/** Whether only a part was asked for, or could be replayed (EVL-35). */
export function isPartial(
  names: readonly string[],
  turns: readonly Turn[],
  unrecorded: readonly string[],
): boolean {
  return (
    names.length > 0 ||
    unrecorded.length > 0 ||
    turns.some(
      ({ played }) =>
        turns.filter((turn) => turn.played === played).length < TRIALS,
    )
  );
}
