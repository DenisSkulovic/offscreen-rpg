import {
  conflict,
  denied,
  type Conflict,
  type DenyReason,
  type Refusal,
} from '../finance/refusal.rules.js';
import type { Route } from '../meters/meter.rules.js';

/* What may be done with one operation, decided from what was read (USG-14 to USG-20, USG-33). */

/** What the caller is answered, and whether the change it asked for is to be written. */
export interface Decided<Answer> {
  readonly answer: Answer;
  readonly write: boolean;
}

const only = <Answer>(answer: Answer): Decided<Answer> => ({
  answer,
  write: false,
});

export interface OperationFacts {
  readonly execution: string | null;
  readonly closedAt: string | null;
  readonly outcome: 'delivered' | 'failed' | null;
}

/** USG-15: the operation, when `execution` is the one it is bound to; none while it never was. */
export function boundTo<Operation extends Pick<OperationFacts, 'execution'>>(
  op: Operation | undefined,
  execution: string | null,
): Operation | Refusal {
  if (op === undefined) {
    return denied('operation_missing');
  }
  return op.execution === execution ? op : denied('execution_mismatch');
}

/** USG-14: an open operation is bound to one execution, once. */
export function decideBinding(
  op: OperationFacts | undefined,
  execution: string,
): Decided<{ readonly status: 'bound' } | Refusal | Conflict> {
  if (op === undefined) {
    return only(denied('operation_missing'));
  }
  if (op.execution !== null) {
    return only(op.execution === execution ? { status: 'bound' } : conflict);
  }
  return op.closedAt === null
    ? { answer: { status: 'bound' }, write: true }
    : only(denied('operation_closed'));
}

/** USG-33: an operation closes once, with one outcome. */
export function decideClosing(
  op: OperationFacts | undefined,
  asked: Pick<OperationFacts, 'execution' | 'outcome'>,
): Decided<{ readonly status: 'closed' } | Refusal | Conflict> {
  const bound = boundTo(op, asked.execution);
  if ('status' in bound) {
    return only(bound);
  }
  if (bound.closedAt !== null) {
    return only(
      bound.outcome === asked.outcome ? { status: 'closed' } : conflict,
    );
  }
  return { answer: { status: 'closed' }, write: true };
}

/** USG-13, USG-70: why the account cannot spend, if it cannot. */
export function payerRefusal(payer: {
  readonly exists: boolean;
  /** Whether the account or the platform is frozen. */
  readonly frozen: boolean;
}): DenyReason | undefined {
  if (!payer.exists) {
    return 'payer_missing';
  }
  return payer.frozen ? 'frozen' : undefined;
}

export interface SpendingOperation {
  readonly closedAt: string | null;
  /** Whether its deadline has passed. */
  readonly expired: boolean;
}

/** USG-17, USG-20: why the operation takes no new reservation or authorization, if it does not. */
export function spendingRefusal(
  op: SpendingOperation,
  payer: DenyReason | undefined,
): DenyReason | undefined {
  if (op.closedAt !== null) {
    return 'operation_closed';
  }
  return op.expired ? 'operation_expired' : payer;
}

/** USG-33: what the released attempts of this route held. */
export function releasedOnRoute(
  route: Route,
  released: readonly (Route & { readonly amount: bigint })[],
): bigint {
  return released
    .filter(
      (r) =>
        r.source === route.source &&
        r.provider === route.provider &&
        r.item === route.item,
    )
    .reduce((sum, r) => sum + r.amount, 0n);
}
