import type { CountedLimit } from '../../allowance/limits/limit.rules.js';
import { buildRouteKey } from '../../allowance/meters/meter.rules.js';
import type { Route } from '../../allowance/meters/meter.rules.js';
import type {
  AttemptState,
  ClosingOutcome,
} from '../../db/tables/column.table.js';
import { conflict, refused } from '../../transaction/refusal.rules.js';
import type {
  Conflict,
  Refusal,
  RefusalCode,
} from '../../transaction/refusal.rules.js';
import type { openInput } from './operation.schema.js';

/** What the caller is answered, and whether the change it asked for is to be written. */
export interface Decided<Answer> {
  readonly answer: Answer;
  readonly write: boolean;
}

export type Opening = ReturnType<typeof openInput.parse>;

/** The operation a task key already has. */
export interface OpenedOperation extends Pick<
  Opening,
  'mode' | 'accountId' | 'maxAttempts' | 'actorId' | 'purpose' | 'subjectId'
> {
  readonly operationId: string;
  /** Whether its deadline is the instant the request names. */
  readonly sameDeadline: boolean;
  readonly allocations: readonly (Route & { readonly capMicrousd: bigint })[];
}

/** The window of an elapsed limit an admitted operation is counted in. */
export interface JoinedWindow {
  readonly limitId: string;
  readonly startsAt: string;
  /** The length of the window this operation opens; null when it joins a current one. */
  readonly opensMinutes: number | null;
}

export interface OperationFacts {
  readonly execution: string | null;
  readonly closedAt: string | null;
  readonly outcome: ClosingOutcome | null;
}

/** An attempt that closing its operation released, and what it held. */
export interface ReleasedAttempt extends Route {
  readonly amount: bigint;
}

export interface SpendingOperation {
  readonly closedAt: string | null;
  /** Whether its deadline has passed. */
  readonly expired: boolean;
}

/** Whether an operation is closed, and which states its attempts are in. */
export interface DeliveryFacts {
  readonly closed: boolean;
  readonly states: readonly AttemptState[];
}

export type Deliverability =
  | { readonly kind: 'clear' | 'absent' | 'closed' }
  | {
      readonly kind: 'blocked';
      readonly reasons: readonly ('attempt_reserved' | 'attempt_authorized')[];
    };

/** The most operations of one account, mode and purpose that count at once (USG-287). */
const MAX_OPEN_OPERATIONS = 3;
/** How long after its deadline an operation counts for a call that nobody settles (USG-288). */
export const UNSETTLED_CALL_COUNTS_FOR_MS = 60 * 60_000;

/** The answer the task key already has, if it was used; allocations compare as a set (USG-11, USG-121). */
export function replayedOpening(
  held: OpenedOperation | undefined,
  asked: Opening,
):
  | { readonly kind: 'existing'; readonly operationId: string }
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
    held.subjectId === asked.subjectId &&
    hasSameAllocations(held.allocations, asked.allocations);
  return same ? { kind: 'existing', operationId: held.operationId } : conflict;
}

/** Each elapsed limit's current window, or a new one that starts at the admission time (USG-64, USG-106). */
export function windowsToJoin(
  counted: readonly CountedLimit[],
  at: string,
): readonly JoinedWindow[] {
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

/** The operation, when `execution` is the one it is bound to; none while it never was (USG-15, USG-127). */
export function boundTo<Operation extends Pick<OperationFacts, 'execution'>>(
  op: Operation | undefined,
  execution: string | null,
): Operation | Refusal {
  if (op === undefined) {
    return refused('operation_missing');
  }
  return op.execution === execution ? op : refused('execution_mismatch');
}

/** An open operation is bound to one execution, once (USG-14, USG-125, USG-126). */
export function decideBinding(
  op: OperationFacts | undefined,
  execution: string,
): Decided<{ readonly kind: 'bound' } | Refusal | Conflict> {
  if (op === undefined) {
    return answerWithoutWriting(refused('operation_missing'));
  }
  if (op.execution !== null) {
    return answerWithoutWriting(
      op.execution === execution ? { kind: 'bound' } : conflict,
    );
  }
  return op.closedAt === null
    ? { answer: { kind: 'bound' }, write: true }
    : answerWithoutWriting(refused('operation_closed'));
}

/** An operation closes once, with one outcome (USG-33, USG-201, USG-202). */
export function decideClosing(
  op: OperationFacts | undefined,
  asked: Pick<OperationFacts, 'execution' | 'outcome'>,
): Decided<{ readonly kind: 'closed' } | Refusal | Conflict> {
  const bound = boundTo(op, asked.execution);
  if ('kind' in bound) {
    return answerWithoutWriting(bound);
  }
  if (bound.closedAt !== null) {
    return answerWithoutWriting(
      bound.outcome === asked.outcome ? { kind: 'closed' } : conflict,
    );
  }
  return { answer: { kind: 'closed' }, write: true };
}

/** What the released attempts of this route held (USG-199). */
export function releasedOnRoute(
  route: Route,
  released: readonly ReleasedAttempt[],
): bigint {
  return released
    .filter((attempt) => buildRouteKey(attempt) === buildRouteKey(route))
    .reduce((sum, { amount }) => sum + amount, 0n);
}

/**
 * Whether the operation can still cost something (USG-288). `OperationRepository.countOpen` says the
 * same in SQL; this is for who holds its operations in memory.
 */
export function countsAsOpen(
  op: {
    readonly closed: boolean;
    readonly deadline: string;
    /** Whether one of its calls is authorized and not settled. */
    readonly inFlight: boolean;
  },
  at: string,
): boolean {
  const past = Date.parse(at) - Date.parse(op.deadline);
  return (
    (!op.closed && past < 0) ||
    (op.inFlight && past < UNSETTLED_CALL_COUNTS_FOR_MS)
  );
}

/** Whether another operation may open beside `counted` of them (USG-287). */
export function countRefusal(counted: number): 'too_many_open' | undefined {
  return counted < MAX_OPEN_OPERATIONS ? undefined : 'too_many_open';
}

/**
 * Why the operation takes no new reservation or authorization, if it does not: it is closed
 * (USG-135, USG-141), its deadline has passed (USG-20, USG-134) or its payer may not spend.
 */
export function spendingRefusal(
  op: SpendingOperation,
  payer: RefusalCode | undefined,
): RefusalCode | undefined {
  if (op.closedAt !== null) {
    return 'operation_closed';
  }
  return op.expired ? 'operation_expired' : payer;
}

/** Whether an open operation holds nothing back; a closed one is `closed` whatever it holds (USG-58, USG-207). */
export function decideDeliverability(
  op: DeliveryFacts | undefined,
): Deliverability {
  if (op === undefined) {
    return { kind: 'absent' };
  }
  if (op.closed) {
    return { kind: 'closed' };
  }
  const reasons = (['reserved', 'authorized'] as const)
    .filter((state) => op.states.includes(state))
    .map((state) => `attempt_${state}` as const);
  return reasons.length === 0
    ? { kind: 'clear' }
    : { kind: 'blocked', reasons };
}

function hasSameAllocations(
  held: OpenedOperation['allocations'],
  asked: Opening['allocations'],
): boolean {
  const wanted = new Map(
    asked.map((route) => [buildRouteKey(route), route.maxMicrousd] as const),
  );
  return (
    held.length === wanted.size &&
    held.every(
      (route) => wanted.get(buildRouteKey(route)) === route.capMicrousd,
    )
  );
}

function answerWithoutWriting<Answer>(answer: Answer): Decided<Answer> {
  return { answer, write: false };
}
