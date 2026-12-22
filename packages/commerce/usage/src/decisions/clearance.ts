import type { AttemptState } from './attempts.js';

/* Whether an operation's or an attempt's result may be used (USG-34, USG-56, USG-58). */

export type ClearanceBlock =
  | 'operation_missing'
  | 'operation_open'
  | 'attempt_reserved'
  | 'attempt_authorized'
  | 'flag_unresolved';

export type OperationClearance =
  | { readonly status: 'clear' }
  | { readonly status: 'blocked'; readonly reasons: readonly ClearanceBlock[] };

/** What an operation still has open. */
export interface OpenWork {
  readonly closed: boolean;
  readonly states: readonly AttemptState[];
  /** Whether a flag of any of its attempts is unresolved. */
  readonly flagged: boolean;
}

function blocksOf({ states, flagged }: OpenWork): ClearanceBlock[] {
  const blocks: ClearanceBlock[] = [];
  if (states.includes('reserved')) {
    blocks.push('attempt_reserved');
  }
  if (states.includes('authorized')) {
    blocks.push('attempt_authorized');
  }
  if (flagged) {
    blocks.push('flag_unresolved');
  }
  return blocks;
}

const answer = (reasons: ClearanceBlock[]): OperationClearance =>
  reasons.length === 0 ? { status: 'clear' } : { status: 'blocked', reasons };

/** USG-34: a result is delivered only from a closed operation with nothing open. */
export function decideClearance(
  work: OpenWork | undefined,
): OperationClearance {
  if (work === undefined) {
    return { status: 'blocked', reasons: ['operation_missing'] };
  }
  const blocks = blocksOf(work);
  return answer(work.closed ? blocks : ['operation_open', ...blocks]);
}

/** USG-58: the same for an operation that is still open; a closed one is `closed` whatever it holds. */
export function decideDeliverability(
  work: OpenWork | undefined,
): OperationClearance | { readonly status: 'absent' | 'closed' } {
  if (work === undefined) {
    return { status: 'absent' };
  }
  return work.closed ? { status: 'closed' } : answer(blocksOf(work));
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
      readonly status: 'clear' | 'pending' | 'flagged';
      /** The settled cost and the provider's effect identity; null until settled. */
      readonly settlement: {
        readonly costMicrousd: bigint;
        readonly effectId: string | null;
      } | null;
    });

/** USG-56: one attempt is clear once settled with no open flag. */
export function decideAttemptClearance(
  attempt: AttemptFacts | undefined,
  flagged: boolean,
): AttemptClearance {
  if (attempt === undefined) {
    return { status: 'absent' };
  }
  const { attemptId, state, amountMicrousd, costMicrousd, effectId } = attempt;
  const unflagged = state === 'settled' ? 'clear' : 'pending';
  return {
    status: flagged ? 'flagged' : unflagged,
    attemptId,
    state,
    amountMicrousd,
    settlement: costMicrousd === null ? null : { costMicrousd, effectId },
  };
}
