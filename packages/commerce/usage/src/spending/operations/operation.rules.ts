import type { ATTEMPT_STATES } from '../../db/tables/index.js';
import {
  conflict,
  denied,
  type Conflict,
  type DenyReason,
  type Refusal,
} from '../../transaction/refusal.rules.js';
import type { CountedLimit } from '../../allowance/limits/limit.rules.js';
import {
  buildRouteKey,
  type Route,
} from '../../allowance/meters/meter.rules.js';
import type { openInput } from './operation.schema.js';

/*
 * What may be done with one operation, decided from what was read: what a repeated opening answers
 * and which windows a new one joins (USG-11, USG-64), binding and closing it (USG-14, USG-15,
 * USG-33) and whether its result may be delivered (USG-58).
 */

/** What the caller is answered, and whether the change it asked for is to be written. */
export interface Decided<Answer> {
  readonly answer: Answer;
  readonly write: boolean;
}

export type AttemptState = (typeof ATTEMPT_STATES)[number];

export type Opening = ReturnType<typeof openInput.parse>;

interface OpenedOperation extends Pick<
  Opening,
  'mode' | 'accountId' | 'maxAttempts' | 'actorId' | 'purpose' | 'storyId'
> {
  readonly operationId: string;
  /** Whether its deadline is the instant the request names. */
  readonly sameDeadline: boolean;
  readonly allocations: readonly (Route & { readonly capMicrousd: bigint })[];
}

const hasSameAllocations = (
  held: OpenedOperation['allocations'],
  asked: Opening['allocations'],
): boolean => {
  const wanted = new Map(
    asked.map((a) => [buildRouteKey(a), a.maxMicrousd] as const),
  );
  return (
    held.length === wanted.size &&
    held.every((a) => wanted.get(buildRouteKey(a)) === a.capMicrousd)
  );
};

/** USG-11: the answer the task key already has, if it was used; allocations compare as a set. */
export function replayedOpening(
  held: OpenedOperation | undefined,
  asked: Opening,
):
  | { readonly status: 'existing'; readonly operationId: string }
  | Conflict
  | undefined {
  if (held === undefined) {
    return undefined;
  }
  const same =
    held.mode === asked.mode &&
    held.accountId === asked.accountId &&
    held.maxAttempts === asked.maxAttempts &&
    held.sameDeadline &&
    held.actorId === asked.actorId &&
    held.purpose === asked.purpose &&
    held.storyId === asked.storyId &&
    hasSameAllocations(held.allocations, asked.allocations);
  return same
    ? { status: 'existing', operationId: held.operationId }
    : conflict;
}

/** The window of an elapsed limit an admitted operation is counted in. */
export interface JoinedWindow {
  readonly limitId: string;
  readonly startsAt: string;
  /** The length of the window this operation opens; null when it joins a current one. */
  readonly opensMinutes: number | null;
}

/** USG-64: each elapsed limit's current window, or a new one that starts at the admission time. */
export function windowsToJoin(
  counted: readonly CountedLimit[],
  at: string,
): JoinedWindow[] {
  return counted
    .filter(({ limit }) => limit.window === 'elapsed')
    .map(({ limit, newestWindow }) =>
      newestWindow?.current === true
        ? {
            limitId: limit.id,
            startsAt: newestWindow.startsAt,
            opensMinutes: null,
          }
        : {
            limitId: limit.id,
            startsAt: at,
            opensMinutes: limit.durationMinutes,
          },
    );
}

export interface OperationFacts {
  readonly execution: string | null;
  readonly closedAt: string | null;
  readonly outcome: 'delivered' | 'failed' | null;
}

const answerWithoutWriting = <Answer>(answer: Answer): Decided<Answer> => ({
  answer,
  write: false,
});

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
    return answerWithoutWriting(denied('operation_missing'));
  }
  if (op.execution !== null) {
    return answerWithoutWriting(
      op.execution === execution ? { status: 'bound' } : conflict,
    );
  }
  return op.closedAt === null
    ? { answer: { status: 'bound' }, write: true }
    : answerWithoutWriting(denied('operation_closed'));
}

/** USG-33: an operation closes once, with one outcome. */
export function decideClosing(
  op: OperationFacts | undefined,
  asked: Pick<OperationFacts, 'execution' | 'outcome'>,
): Decided<{ readonly status: 'closed' } | Refusal | Conflict> {
  const bound = boundTo(op, asked.execution);
  if ('status' in bound) {
    return answerWithoutWriting(bound);
  }
  if (bound.closedAt !== null) {
    return answerWithoutWriting(
      bound.outcome === asked.outcome ? { status: 'closed' } : conflict,
    );
  }
  return { answer: { status: 'closed' }, write: true };
}

/** USG-33: what the released attempts of this route held. */
export function releasedOnRoute(
  route: Route,
  released: readonly (Route & { readonly amount: bigint })[],
): bigint {
  return released
    .filter((r) => buildRouteKey(r) === buildRouteKey(route))
    .reduce((sum, r) => sum + r.amount, 0n);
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
