import type { TurnCode } from '@offscreen/agents/turn';
import type { FailureReason } from './context.js';

export type TurnResult =
  | { readonly kind: 'sealed' }
  | { readonly kind: 'failed'; readonly reason: FailureReason }
  | { readonly kind: 'held' };

const failed = (reason: FailureReason): TurnResult => ({
  kind: 'failed',
  reason,
});

/** Turn codes that are known limits, known failures or unknown outcomes (SP-46, SP-172). */
const RESULTS: Readonly<Record<TurnCode, TurnResult>> = {
  ok: { kind: 'sealed' },
  deadline: failed('deadline'),
  cancelled: failed('cancelled'),
  'step-limit': failed('work_limit'),
  'tool-limit': failed('work_limit'),
  'context-limit': failed('work_limit'),
  'generation-limit': failed('work_limit'),
  'capacity-limit': failed('work_limit'),
  'invalid-proposal': failed('invalid_proposal'),
  'invalid-answer': failed('invalid_proposal'),
  'unknown-effect': { kind: 'held' },
  'generation-unresolved': { kind: 'held' },
  'context-incompatible': failed('model_failure'),
  'duplicate-conflict': failed('model_failure'),
  'effect-denied': failed('model_failure'),
  'effect-failed': failed('model_failure'),
  'generation-failed': failed('model_failure'),
  'invalid-admission': failed('model_failure'),
};

export const resultOf = (code: TurnCode): TurnResult => RESULTS[code];
