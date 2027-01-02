import type { TrialEnd } from '../trial/trial.types.js';

interface MissedExpectation {
  /** Counted from 1. */
  readonly number: number;
  readonly target: string;
  readonly operator: string;
}

/** What is told of one trial. */
export interface PlayedTrial {
  readonly name: string;
  readonly end: TrialEnd;
  readonly missed: readonly MissedExpectation[];
}
