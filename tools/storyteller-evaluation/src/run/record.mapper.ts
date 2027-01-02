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
}

interface Run {
  readonly checkout: Checkout;
  /** Every case that was read. */
  readonly cases: readonly PlayableCase[];
  readonly plan: {
    readonly cases: readonly string[];
    readonly heldOut: boolean;
    readonly trials: number;
  };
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
      .map(({ played, trial, play: { facts, ...play }, verdicts }) => ({
        case: played.name,
        trial,
        ...toDigests(played),
        ...play,
        ...facts,
        ...(verdicts && {
          expectations: played.content.expect.map((expectation, at) => ({
            ...expectation,
            verdict: verdicts[at],
          })),
        }),
      })),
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
