import type { Refusal } from '@offscreen/story-play';

import type { TrialEnd } from './trial.types.js';

/** What a step left, once its Workflow has ended. */
export interface StepFacts {
  /** The number of a measured step, counted from 1; none for a step of the history. */
  readonly measured: number | undefined;
  /** Why the step ended as failed, if it did. */
  readonly failure: string | undefined;
  /** Whether the model was asked more often than it has replies. */
  readonly hasRunOut: boolean;
  /** How many replies the step did not ask for. */
  readonly left: number;
}

/** Whether the trial ends with this step: the command's own fault comes before the Storyteller's. */
export function decideTrialEnd({
  measured,
  failure,
  hasRunOut,
  left,
}: StepFacts): TrialEnd | undefined {
  if (hasRunOut) {
    return { kind: 'broken', reason: 'replies_ran_out' };
  }
  if (failure === undefined) {
    return left > 0
      ? { kind: 'broken', reason: 'replies_left_over' }
      : undefined;
  }
  return measured === undefined
    ? { kind: 'broken', reason: `history_failed: ${failure}` }
    : { kind: 'failed', step: measured, reason: failure };
}

/** What went wrong with a trial that could not be played, with what caused it (EVL-59). */
export function toBroken(error: unknown): TrialEnd {
  return { kind: 'broken', reason: toReason(error) };
}

function toReason(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const { message, cause } = error;
  // The SDK names the failure of a Worker beside that of what it was running for.
  const first =
    cause instanceof Object && 'workerError' in cause
      ? cause.workerError
      : cause;
  return first instanceof Error ? `${message}: ${toReason(first)}` : message;
}

/** What Story Play answered; a refusal breaks the trial with what was asked (EVL-59). */
export function requireAnswer<Answer extends object>(
  asked: string,
  answer: Answer | Refusal,
): Answer {
  if (isRefused(answer)) {
    throw new Error(`${asked}: ${answer.refused}`);
  }
  return answer;
}

export function isRefused(answer: object): answer is Refusal {
  return 'refused' in answer;
}
