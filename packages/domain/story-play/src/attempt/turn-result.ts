import type { TurnCode } from '@offscreen/agents/turn';
import type { FailureReason } from './context.js';

export type TurnResult =
  | { readonly kind: 'sealed' }
  | { readonly kind: 'failed'; readonly reason: FailureReason };

const failed = (reason: FailureReason): TurnResult => ({
  kind: 'failed',
  reason,
});

/** Turn codes that are limits or failures, an unknown outcome included (SP-46, SP-172). */
const RESULTS: Readonly<Record<TurnCode, TurnResult>> = {
  ok: { kind: 'sealed' },
  deadline: failed('deadline'),
  cancelled: failed('cancelled'),
  'step-limit': failed('work_limit'),
  'context-limit': failed('work_limit'),
  'generation-limit': failed('work_limit'),
  'capacity-limit': failed('work_limit'),
  'invalid-proposal': failed('invalid_proposal'),
  'invalid-answer': failed('invalid_proposal'),
  'unknown-effect': failed('model_failure'),
  'generation-unresolved': failed('model_failure'),
  'context-incompatible': failed('model_failure'),
  'duplicate-conflict': failed('model_failure'),
  'effect-denied': failed('model_failure'),
  'effect-failed': failed('model_failure'),
  'generation-failed': failed('model_failure'),
  'invalid-admission': failed('model_failure'),
};

export const resultOf = (code: TurnCode): TurnResult => RESULTS[code];

/**
 * SP-46: the work ran out (a limit, or a final step that did not submit, AGT-9); that is an invalid
 * proposal only when the last submission was refused.
 */
export function withRunOut(
  result: TurnResult,
  turnCode: TurnCode,
  submissionRefused: boolean,
): TurnResult {
  const ranOut =
    result.kind === 'failed' &&
    (result.reason === 'work_limit' || turnCode === 'invalid-proposal');
  if (!ranOut) {
    return result;
  }
  return {
    kind: 'failed',
    reason: submissionRefused ? 'invalid_proposal' : 'work_limit',
  };
}
