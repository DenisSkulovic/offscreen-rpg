import type { TurnCode } from '@offscreen/agents/turn';
import type { FailureReason } from '../schemas/shapes.js';

export type TurnEnd =
  | { readonly kind: 'sealed' }
  | { readonly kind: 'failed'; readonly reason: FailureReason };

const failed = (reason: FailureReason): TurnEnd => ({ kind: 'failed', reason });

/** Turn codes that are limits or failures, an unknown outcome included (SP-46, SP-172). */
const ENDS: Readonly<Record<TurnCode, TurnEnd>> = {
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

/**
 * How the turn ended for its attempt. A failed model call says why better than the turn's code does.
 * Work that ran out (a limit, or a final step that did not submit, AGT-9) is an invalid proposal
 * only when the last submission was refused (SP-46).
 */
export function decideTurnEnd(facts: {
  readonly turnCode: TurnCode;
  readonly modelFailure: FailureReason | undefined;
  readonly endedOnRefusedSubmission: boolean;
}): TurnEnd {
  const { turnCode, modelFailure, endedOnRefusedSubmission } = facts;
  const end =
    modelFailure === undefined ? ENDS[turnCode] : failed(modelFailure);
  const ranOut =
    end.kind === 'failed' &&
    (end.reason === 'work_limit' || turnCode === 'invalid-proposal');
  if (!ranOut) {
    return end;
  }
  return failed(endedOnRefusedSubmission ? 'invalid_proposal' : 'work_limit');
}
