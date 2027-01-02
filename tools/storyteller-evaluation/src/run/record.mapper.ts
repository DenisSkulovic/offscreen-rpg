import { createHash } from 'node:crypto';

import type { PlayableCase } from '../cases/case.types.js';
import type { Verdict } from '../expectations/expectation.rules.js';
import { SCRIPTED_ROUTE } from '../trial/scripted-route.types.js';
import type { TrialPlay } from '../trial/trial.types.js';
import type { Checkout } from './run.types.js';

/** One trial of a run with what was judged of it. */
export interface TrialResult {
  readonly played: PlayableCase;
  /** Counted from 1. */
  readonly trial: number;
  readonly play: TrialPlay;
  /** None for a broken trial. */
  readonly verdicts: readonly Verdict[] | undefined;
  /** The recorded answers that the trial was replayed from. */
  readonly replayed?: readonly unknown[] | undefined;
  /** What is wrong with the recording of the trial. */
  readonly problem?: string | undefined;
}

interface Run {
  readonly checkout: Checkout;
  /** Every case that was read. */
  readonly cases: readonly PlayableCase[];
  readonly plan: {
    readonly cases: readonly string[];
    readonly heldOut: boolean;
    /** Of each case, or for a replay the recorded trials by case. */
    readonly trials: number | Readonly<Record<string, readonly number[]>>;
    readonly replay: boolean;
  };
  readonly unrecorded: readonly string[];
  readonly leftOut: readonly string[];
  readonly complete: boolean;
  readonly partial: boolean;
  readonly results: readonly TrialResult[];
}

/** The record of a run, by which it can be judged again without asking the model (EVL-30, EVL-43 to EVL-47). */
export function toRunRecord({ checkout, cases, results, ...run }: Run) {
  return {
    ...checkout,
    casesDigest: toDigest(
      cases.map((one) => [one.name, ...Object.values(toDigests(one))]),
    ),
    route: SCRIPTED_ROUTE,
    ...run,
    results: results
      .toSorted(
        (one, other) =>
          one.played.name.localeCompare(other.played.name) ||
          one.trial - other.trial,
      )
      .map(toResult),
  };
}

function toResult({
  played,
  trial,
  play: { end, attempts, requests, prompt, libraryBefore, steps, facts },
  verdicts,
  replayed,
  problem,
}: TrialResult) {
  return {
    case: played.name,
    trial,
    ...toDigests(played),
    // Of a replay the answers that were played are the recorded ones (EVL-31).
    ...(replayed && { answersDigest: toDigest(replayed) }),
    end,
    attempts,
    requests,
    prompt,
    libraryBefore,
    steps,
    ...facts,
    ...(problem !== undefined && { problem }),
    ...(verdicts && {
      expectations: played.content.expect.map((expectation, at) => ({
        ...expectation,
        ...verdicts[at],
      })),
    }),
  };
}

function toDigests({ content, documents, instructions, answer }: PlayableCase) {
  return {
    caseDigest: toDigest({ content, documents, instructions }),
    answersDigest: toDigest(answer),
  };
}

function toDigest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
