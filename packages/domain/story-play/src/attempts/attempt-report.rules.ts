import type { AttemptEndReport } from '../story/attempt-end.types.js';
import type { AttemptView } from '@offscreen/usage/composition';
import type { Mode } from '../story/story-play.types.js';
import { toStepKind } from './attempt.rules.js';
import type { AttemptEnding, StepRow } from './attempt.types.js';

/** What the host is told of an ended attempt, from its step, its operation and how it ended (SP-224). */
export function describeAttemptEnd(
  ended: {
    readonly attempt: Pick<StepRow['attempt'], 'id'>;
    readonly step: Pick<StepRow['step'], 'storyId' | 'kind'>;
  },
  operation: {
    readonly mode: Mode;
    readonly attempts: readonly AttemptView[];
  },
  ending: AttemptEnding,
): AttemptEndReport {
  const { attempt, step } = ended;
  const { outcome, reason, tally } = ending;
  return {
    storyId: step.storyId,
    attemptId: attempt.id,
    stepKind: toStepKind(step.kind),
    mode: operation.mode,
    outcome,
    ...(reason !== undefined && { reason }),
    ...calculateAttemptTotals(operation.attempts),
    ...tally,
  };
}

/** The model calls sent or possibly sent, and what Usage has settled of them (SP-227). */
export function calculateAttemptTotals(
  calls: readonly AttemptView[],
): Pick<
  AttemptEndReport,
  | 'modelCalls'
  | 'inputTokens'
  | 'outputTokens'
  | 'costUsd'
  | 'costEstimatedCalls'
> {
  const sent = calls.filter(
    ({ state }) => state === 'authorized' || state === 'settled',
  );
  const measured = (name: string) =>
    sent.reduce((sum, call) => sum + (call.measurements?.[name] ?? 0), 0);
  const cost = sent.reduce((sum, call) => sum + (call.costMicrousd ?? 0n), 0n);
  return {
    modelCalls: sent.length,
    inputTokens: measured('input_tokens'),
    outputTokens: measured('output_tokens'),
    costUsd: Number(cost) / 1e6,
    costEstimatedCalls: sent.filter((call) => call.costBasis === 'estimated')
      .length,
  };
}
