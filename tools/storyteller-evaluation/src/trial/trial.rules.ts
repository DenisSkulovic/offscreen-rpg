import type { Refusal } from '@offscreen/story-play';
import type { InspectionSteps } from '@offscreen/story-play/schemas';
import { z } from 'zod';

import { NOT_RECORDED } from './trial.types.js';
import type { ModelFacts, TrialEnd } from './trial.types.js';

export const UNKNOWN_FACTS: ModelFacts = {
  model: NOT_RECORDED,
  calls: NOT_RECORDED,
  tokens: NOT_RECORDED,
  costMicrousd: NOT_RECORDED,
};

const countedSchema = z.object({
  usage: z.object({ inputTokens: z.int(), outputTokens: z.int() }),
});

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
  /** The digest of a request that a replay had no answer for. */
  readonly missed?: string | undefined;
}

/** Whether the trial ends with this step: the command's own fault comes before the Storyteller's. */
export function decideTrialEnd({
  measured,
  failure,
  hasRunOut,
  left,
  missed,
}: StepFacts): TrialEnd | undefined {
  if (missed !== undefined) {
    return toNotRecorded(missed);
  }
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

/** A replay had no answer for the request of this digest (EVL-80). */
export function toNotRecorded(digest: string): TrialEnd {
  return { kind: 'broken', reason: `not_recorded ${digest}` };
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

/** What the inspection gives of the model: what is missing is not a zero (EVL-32). */
export function toModelFacts(steps: Readonly<InspectionSteps>): ModelFacts {
  const attempts = steps.flatMap((step) => step.attempts);
  const calls = attempts.flatMap((attempt) => attempt.calls);
  const counted = calls.map(({ output }) => readTokens(output));
  const known = counted.filter((tokens) => tokens !== undefined);
  const costs = attempts.map(({ expense }) => expense);
  const models = new Set(calls.map(({ sentWith }) => sentWith?.model));
  const [model] = models;
  // A call without a kept result may have a cost that is still pending.
  const settled =
    calls.every(({ output }) => output !== null) &&
    costs.every((cost) => /^\d+$/u.test(cost));
  return {
    model: models.size === 1 && model !== undefined ? model : NOT_RECORDED,
    calls: calls.length,
    tokens:
      known.length === calls.length
        ? {
            input: known.reduce((sum, { inputTokens }) => sum + inputTokens, 0),
            output: known.reduce(
              (sum, { outputTokens }) => sum + outputTokens,
              0,
            ),
          }
        : NOT_RECORDED,
    costMicrousd: settled
      ? String(costs.reduce((sum, cost) => sum + BigInt(cost), 0n))
      : NOT_RECORDED,
  };
}

/** The counts that the kept result of one call states. */
function readTokens(output: string | null) {
  if (output === null) {
    return undefined;
  }
  try {
    return countedSchema.safeParse(JSON.parse(output)).data?.usage;
  } catch {
    // A text that is not there, or erased, is no JSON.
    return undefined;
  }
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
