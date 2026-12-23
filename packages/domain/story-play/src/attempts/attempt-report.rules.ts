import type { AttemptEndReport } from '../story/attempt-end.types.js';
import type { AttemptView } from '@offscreen/usage/composition';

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
