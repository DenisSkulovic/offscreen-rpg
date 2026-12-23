import type { AttemptState } from '../attempting/attempt.rules.js';

/* Whether an operation's or an attempt's result may be used (USG-56, USG-58). */

export type Deliverability =
  | { readonly status: 'clear' | 'absent' | 'closed' }
  | {
      readonly status: 'blocked';
      readonly reasons: readonly ('attempt_reserved' | 'attempt_authorized')[];
    };

/** USG-58: whether an open operation holds nothing back; a closed one is `closed` whatever it holds. */
export function decideDeliverability(
  op:
    | { readonly closed: boolean; readonly states: readonly AttemptState[] }
    | undefined,
): Deliverability {
  if (op === undefined) {
    return { status: 'absent' };
  }
  if (op.closed) {
    return { status: 'closed' };
  }
  const reasons = (['reserved', 'authorized'] as const)
    .filter((state) => op.states.includes(state))
    .map((state) => `attempt_${state}` as const);
  return reasons.length === 0
    ? { status: 'clear' }
    : { status: 'blocked', reasons };
}

interface AttemptFacts {
  readonly attemptId: string;
  readonly state: AttemptState;
  /** What was reserved for the attempt. */
  readonly amountMicrousd: bigint;
  readonly costMicrousd: bigint | null;
  readonly effectId: string | null;
}

export type AttemptClearance =
  | { readonly status: 'absent' }
  | (Pick<AttemptFacts, 'attemptId' | 'state' | 'amountMicrousd'> & {
      readonly status: 'clear' | 'pending';
      /** The settled cost and the provider's effect identity; null until settled. */
      readonly settlement: {
        readonly costMicrousd: bigint;
        readonly effectId: string | null;
      } | null;
    });

/** USG-56: one attempt is clear once settled. */
export function decideAttemptClearance(
  attempt: AttemptFacts | undefined,
): AttemptClearance {
  if (attempt === undefined) {
    return { status: 'absent' };
  }
  const { attemptId, state, amountMicrousd, costMicrousd, effectId } = attempt;
  return {
    status: state === 'settled' ? 'clear' : 'pending',
    attemptId,
    state,
    amountMicrousd,
    settlement: costMicrousd === null ? null : { costMicrousd, effectId },
  };
}
