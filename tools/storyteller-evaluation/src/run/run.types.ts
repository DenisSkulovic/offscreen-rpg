import type { TrialEnd } from '../trial/trial.types.js';

/** What Git says of the checkout of a run. */
export interface Checkout {
  readonly commit: string;
  readonly changed: boolean | 'not recorded';
}

export interface RunRequest {
  /** The cases to play; none named is every case. */
  readonly names: readonly string[];
  /** Whether the held-out cases are played, in place of all others. */
  readonly heldOut: boolean;
  /** Of each case. */
  readonly trials: number;
  /** Where the record is written. */
  readonly file: string;
  /** Aborted when the run is to end early (EVL-65). */
  readonly interrupted: AbortSignal;
}

interface MissedExpectation {
  /** Counted from 1. */
  readonly number: number;
  readonly target: string;
  readonly operator: string;
  readonly reason: string;
}

/** What is told of one trial. */
export interface PlayedTrial {
  readonly name: string;
  readonly trial: number;
  readonly end: TrialEnd;
  readonly missed: readonly MissedExpectation[];
}

export interface Conclusion {
  readonly complete: boolean;
  readonly partial: boolean;
}
