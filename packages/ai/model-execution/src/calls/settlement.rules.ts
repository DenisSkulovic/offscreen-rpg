import type { StepOutcome } from '@offscreen/models/execution';
import type { ModelCallResult } from './record/model-call.types.js';

/** A sent call whose settlement is decided: its result, or why it has none yet. */
export type Settled = ModelCallResult | 'changed' | 'usage-refused';

/** What the settlement transaction did to the call's row. */
export type Closed =
  | { readonly kind: 'accepted'; readonly digest: string }
  | { readonly kind: 'settled' | 'stopped' | 'changed' | 'usage-refused' };

/** Whether the output of a sent call may continue the step at all (MEX-15). */
export const isAcceptable = (outcome: StepOutcome, cancelled: boolean) =>
  (outcome.result.kind === 'answer' || outcome.result.kind === 'proposals') &&
  outcome.cleanup === 'confirmed' &&
  !cancelled;

/** A settled call whose result is not used ends the step as failed; a cancelled one hands its proposals back. */
function toUnusedResult(
  outcome: StepOutcome,
  cancelled: boolean,
  cutOff: boolean,
): ModelCallResult {
  if (cancelled && outcome.result.kind === 'proposals') {
    return {
      kind: 'failed',
      reason: 'cancelled',
      unusedCalls: outcome.result.calls.map(
        ({ toolCallId, toolName, input }) => ({ toolCallId, toolName, input }),
      ),
    };
  }
  if (cancelled) {
    return { kind: 'failed', reason: 'cancelled' };
  }
  const late =
    cutOff ||
    ('code' in outcome.result && outcome.result.code === 'deadline-exhausted');
  return { kind: 'failed', reason: late ? 'deadline' : 'model_failure' };
}

/** What the settlement transaction decided, as the call's result. */
export function toSettledResult(
  done: Closed,
  sent: {
    readonly outcome: StepOutcome;
    readonly cancelled: boolean;
    readonly cutOff: boolean;
    readonly callId: string;
    readonly resultText: string;
  },
): Settled {
  const { outcome, cancelled, callId, resultText } = sent;
  switch (done.kind) {
    case 'usage-refused':
    case 'changed':
      return done.kind;
    case 'settled':
    case 'stopped':
      return toUnusedResult(
        outcome,
        cancelled || done.kind === 'stopped',
        sent.cutOff,
      );
    case 'accepted':
      return { kind: 'accepted', callId, digest: done.digest, resultText };
  }
}
