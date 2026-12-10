import { readResult } from './classify.js';
import {
  outcomeOf,
  stepFailure,
  type Cause,
  type LaneCost,
  type LaneNativeResult,
  type LaneQuantity,
  type LaneStepObservation,
  type LaneVerdict,
  type Obs,
  type Read,
  type Sent,
  type StepShape,
} from './result.js';
export type { LaneNativeResult, LaneStepObservation } from './result.js';

// Legacy generation lane (`stepOperation`): drives Story Play's reserve, authorize and settle ports around one send.
// The step lifecycle belongs to Story Play (CONTRACT, Not required); this file goes when Story Play calls
// `StepInvoker.invoke` directly, after USG-REQ-02 merges (README, known gaps).

export type HoldReason =
  'overrun' | 'missing-metering' | 'route-anomaly' | 'incompatible';
export type UnresolvedReason =
  | 'reserve-unknown'
  | 'reservation-open'
  | 'authorization-unknown'
  | 'possibly-dispatched'
  | 'contradictory-evidence'
  | 'commit-unknown'
  | 'cleanup-unconfirmed'
  | 'pending';

export type FinancialDisposition =
  | { readonly kind: 'not-sent'; readonly acknowledged: true }
  | { readonly kind: 'settled-compatible'; readonly acknowledged: true }
  | { readonly kind: 'settled-held'; readonly reason: HoldReason }
  | { readonly kind: 'unresolved'; readonly reason: UnresolvedReason };

/** The attempt a port is asked about: the operation and the consumer's unique logical attempt id. */
export interface AttemptRef {
  readonly operationId: string;
  readonly logicalAttemptId: string;
}

/** Time reserved after the deadline so the attempt can still be settled. */
const SETTLE_MARGIN_MS = 1_000;
/** How long an aborted native call may take to return before it is treated as hung. */
const CLEANUP_MS = 10_000;

export type SettlementResult =
  FinancialDisposition | { readonly kind: 'ack-unknown' };

async function settled<R>(work: () => Promise<R>, fallback: R): Promise<R> {
  try {
    return await work();
  } catch {
    return fallback;
  }
}

// ---------------------------------------------------------------------------------------------
// Step lane (AGF-01 T01). One owner context, many logical steps; one physical send per step.
// Admission, caps, fencing and sticky stops belong to the ports' owners (Usage and the consumer), never to
// memory here. The native call is injected (`invokeNative`).
// ---------------------------------------------------------------------------------------------

/** Structural match of record section 3.2 `StepRequest`, generic over the native message type. */
export interface LaneStepRequest<Msg> extends StepShape {
  readonly operationRef?: string;
  readonly stepId: string;
  readonly logicalAttemptId: string;
  readonly instructions: string;
  readonly messages: readonly Msg[];
  readonly exposure: readonly string[];
  readonly finalOnly: boolean;
  readonly terminal: 'text' | 'object' | { readonly tool: string }; // a tool terminal (OD-3) runs as an ordinary tool step: no native output spec
  /** `deadlineAt` is the step's absolute deadline (epoch ms); the caller folds any step cap into it. */
  readonly remaining: {
    readonly deadlineAt: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
  };
}

export interface LaneNativeRequest<Msg, Tools, Spec> {
  readonly instructions: string;
  readonly messages: readonly Msg[];
  /** `none` and no `tools` key for a final-only step. */
  readonly toolChoice: 'auto' | 'none';
  readonly tools?: Tools;
  readonly output?: Spec;
  readonly abortSignal: AbortSignal;
}
/** What the lane tells the disposition port about one attempt. Absent is never zero. */
export interface LaneObservation {
  /** False when `invokeNative` was never called for this attempt. */
  readonly sent: boolean;
  /** True when `authorizeDispatch` returned `authorized` before this settlement. */
  readonly authorized: boolean;
  readonly result:
    'accepted' | 'rejected' | 'error' | 'interrupted' | 'not-sent';
  readonly code: string;
  readonly quantity: LaneQuantity;
  readonly cost: LaneCost;
  readonly cleanup: 'confirmed' | 'unconfirmed';
  /** Lane-requested sticky stop; the port records it (it also derives its own from the settlement). */
  readonly stop?: string;
}

/** The ports one step uses. Opening and closing the operation belong to the owner, outside this lane. */
export interface StepOperationPorts<Msg, Tools, Spec, Obj> {
  /** Reserve the attempt's money; the port also fences the executor and refuses a duplicate or competing attempt. */
  reserveAttempt(
    attempt: AttemptRef,
  ): Promise<'reserved' | 'denied' | 'unknown'>;
  authorizeDispatch(
    attempt: AttemptRef,
  ): Promise<'authorized' | 'denied' | 'unknown'>;
  /** Frozen schema-only tool subset for the exposure names, or undefined when a name is unknown. */
  selectTools(exposure: readonly string[]): Tools | undefined;
  /** Native structured-output specification for `terminal: 'object'`. */
  readonly outputSpec?: Spec;
  settleAttempt(
    attempt: AttemptRef,
    observation: LaneObservation,
  ): Promise<SettlementResult>;
  invokeNative(
    request: LaneNativeRequest<Msg, Tools, Spec>,
  ): Promise<LaneNativeResult<Msg, Obj>>;
}

/** The observation for a settlement that is not a plain acknowledgement; undefined when it is one. */
function settlementFailure(settlement: SettlementResult) {
  if (settlement.kind === 'ack-unknown') {
    return stepFailure('unknown', 'settlement-ack-unknown');
  }
  if (settlement.kind === 'unresolved') {
    return stepFailure('unknown', settlement.reason);
  }
  if (settlement.kind === 'settled-held') {
    return stepFailure('failed', 'settled-held');
  }
  return undefined;
}

/** Everything one attempt's phases share. */
interface Run<Msg, Tools, Spec, Obj> {
  readonly attempt: AttemptRef;
  readonly request: LaneStepRequest<Msg>;
  readonly tools: Tools | undefined;
  readonly ports: StepOperationPorts<Msg, Tools, Spec, Obj>;
  /** Fires on caller abort or deadline. */
  readonly stop: AbortSignal;
  /** Why the step must stop now, from the facts and not from a callback having run; caller abort wins. */
  readonly causeNow: () => Cause | undefined;
}

const validRequest = (
  operationId: string,
  request: LaneStepRequest<unknown>,
): boolean =>
  operationId !== '' &&
  typeof request.logicalAttemptId === 'string' &&
  request.logicalAttemptId !== '' &&
  Number.isFinite(request.remaining.deadlineAt);

/**
 * One logical step: local validation, reserve, authorize, exactly one `invokeNative`, `settleAttempt` and
 * classification. A step never resends and never regenerates. `request.remaining.deadlineAt` is the one deadline:
 * it is turned into a duration once, so a later wall-clock jump cannot extend it. `SETTLE_MARGIN_MS` of it is kept
 * for settlement. A timer aborts the model call; the monotonic instant is what the admission boundaries check,
 * because a timer callback can be delayed behind a slow reserve or authorize.
 */
export async function stepOperation<Msg, Tools, Spec, Obj>(
  operationId: string,
  request: LaneStepRequest<Msg>,
  ports: StepOperationPorts<Msg, Tools, Spec, Obj>,
  signal: AbortSignal,
): Promise<LaneStepObservation<Msg, Obj>> {
  if (typeof operationId !== 'string' || !validRequest(operationId, request)) {
    return stepFailure('refused', 'request-invalid');
  }
  if (signal.aborted) {
    return stepFailure('cancelled', 'caller-abort');
  }
  const tools = request.finalOnly
    ? undefined
    : await settled(async () => ports.selectTools(request.exposure), undefined);
  const refusal = localRefusal(request, ports, tools);
  if (refusal !== undefined) {
    return stepFailure('refused', refusal);
  }
  const budgetMs = request.remaining.deadlineAt - Date.now() - SETTLE_MARGIN_MS;
  if (budgetMs <= 0) {
    return stepFailure('refused', 'deadline-exhausted');
  }
  const expiresAt = performance.now() + budgetMs;
  const expiry = new AbortController();
  const timer = setTimeout(() => {
    expiry.abort();
  }, budgetMs);
  try {
    return await runAttempt({
      attempt: { operationId, logicalAttemptId: request.logicalAttemptId },
      request,
      tools,
      ports,
      stop: AbortSignal.any([signal, expiry.signal]),
      causeNow: () => {
        if (signal.aborted) {
          return 'caller-abort';
        }
        return expiry.signal.aborted || performance.now() >= expiresAt
          ? 'deadline-exhausted'
          : undefined;
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

/** The local reason this step cannot be sent at all, before any port is called. */
function localRefusal<Msg, Tools, Spec, Obj>(
  request: LaneStepRequest<Msg>,
  ports: StepOperationPorts<Msg, Tools, Spec, Obj>,
  tools: Tools | undefined,
): string | undefined {
  if (!request.finalOnly && tools === undefined) {
    return 'exposure-unknown';
  }
  if (request.terminal === 'object' && ports.outputSpec === undefined) {
    return 'output-spec-missing';
  }
  return undefined;
}

/** Settles an attempt that never reached `invokeNative`, then maps to a refusal or cancellation. */
async function releaseUnsent<Msg, Tools, Spec, Obj>(
  run: Run<Msg, Tools, Spec, Obj>,
  authorized: boolean,
  kind: 'refused' | 'cancelled',
  code: string,
): Promise<Obs<Msg, Obj>> {
  const settlement = await settled<SettlementResult>(
    () =>
      run.ports.settleAttempt(run.attempt, {
        sent: false,
        authorized,
        result: 'not-sent',
        code,
        quantity: { state: 'absent' },
        cost: { state: 'absent' },
        cleanup: 'confirmed',
        ...(authorized ? { stop: 'authorization-unreleased' } : {}),
      }),
    { kind: 'ack-unknown' },
  );
  if (authorized && settlement.kind === 'not-sent') {
    return stepFailure('unknown', 'authorization-unreleased');
  }
  if (settlement.kind === 'settled-compatible') {
    return stepFailure('unknown', 'contradictory-evidence');
  }
  return settlementFailure(settlement) ?? stepFailure(kind, code);
}

/** Releases the attempt when the step must stop before the send; undefined when it may go on. */
function stoppedBeforeSend<Msg, Tools, Spec, Obj>(
  run: Run<Msg, Tools, Spec, Obj>,
  authorized: boolean,
): Promise<Obs<Msg, Obj>> | undefined {
  const cause = run.causeNow();
  if (cause === undefined) {
    return undefined;
  }
  const kind = cause === 'caller-abort' ? 'cancelled' : 'refused';
  return releaseUnsent(run, authorized, kind, cause);
}

/** Reserve and authorize. Returns the observation that ends the step, or undefined when the send may go ahead. */
async function admit<Msg, Tools, Spec, Obj>(
  run: Run<Msg, Tools, Spec, Obj>,
): Promise<Obs<Msg, Obj> | undefined> {
  const reserved = await settled(
    () => run.ports.reserveAttempt(run.attempt),
    'unknown' as const,
  );
  if (reserved === 'unknown') {
    return stepFailure('unknown', 'reserve-unknown');
  }
  if (reserved === 'denied') {
    return releaseUnsent(run, false, 'refused', 'reservation-denied');
  }
  const afterReserve = stoppedBeforeSend(run, false);
  if (afterReserve !== undefined) {
    return afterReserve;
  }
  const authorized = await settled(
    () => run.ports.authorizeDispatch(run.attempt),
    'unknown' as const,
  );
  if (authorized === 'unknown') {
    return stepFailure('unknown', 'authorization-unknown');
  }
  if (authorized === 'denied') {
    return releaseUnsent(run, false, 'refused', 'authorization-denied');
  }
  return stoppedBeforeSend(run, true);
}

/** Reserve, authorize, send once, settle. */
async function runAttempt<Msg, Tools, Spec, Obj>(
  run: Run<Msg, Tools, Spec, Obj>,
): Promise<Obs<Msg, Obj>> {
  const ended = await admit(run);
  if (ended !== undefined) {
    return ended;
  }
  const { request, ports } = run;
  const { sent, cause } = await sendOnce(
    ports,
    {
      instructions: request.instructions,
      messages: request.messages,
      toolChoice: request.finalOnly ? 'none' : 'auto',
      ...(run.tools === undefined ? {} : { tools: run.tools }),
      ...(request.terminal === 'object' && ports.outputSpec !== undefined
        ? { output: ports.outputSpec }
        : {}),
      abortSignal: run.stop,
    },
    run.stop,
    run.causeNow,
  );
  return settleSent(run, readResult(request, sent), cause);
}

/** What the lane asks the port to record as a stop: the cause, else unconfirmed cleanup, else invalid quantity. */
function stopCode(read: Read<unknown, unknown>, cause: Cause | undefined) {
  if (cause !== undefined) {
    return cause;
  }
  if (read.cleanup === 'unconfirmed') {
    return 'cleanup-unconfirmed';
  }
  return read.quantity.state === 'known' ? undefined : 'quantity-invalid';
}

function resultOf(
  verdict: LaneVerdict<unknown, unknown>,
  cause: Cause | undefined,
): LaneObservation['result'] {
  if (cause !== undefined || verdict.kind === 'unknown') {
    return 'interrupted';
  }
  if (verdict.kind === 'accepted' || verdict.kind === 'error') {
    return verdict.kind;
  }
  return 'rejected';
}

/** Settles the sent attempt, and only then maps the evidence to the step's outcome. */
async function settleSent<Msg, Tools, Spec, Obj>(
  run: Run<Msg, Tools, Spec, Obj>,
  read: Read<Msg, Obj>,
  cause: Cause | undefined,
): Promise<Obs<Msg, Obj>> {
  const { verdict, quantity, cost, cleanup } = read;
  const stop = stopCode(read, cause);
  const settlement = await settled<SettlementResult>(
    () =>
      run.ports.settleAttempt(run.attempt, {
        sent: true,
        authorized: true,
        result: resultOf(verdict, cause),
        code:
          cause ?? (verdict.kind === 'accepted' ? 'accepted' : verdict.code),
        quantity,
        cost,
        cleanup,
        ...(stop === undefined ? {} : { stop }),
      }),
    { kind: 'ack-unknown' },
  );
  if (settlement.kind === 'not-sent') {
    return stepFailure(
      'unknown',
      verdict.kind === 'accepted' || verdict.kind === 'rejected'
        ? 'contradictory-evidence'
        : 'authorization-unreleased',
    );
  }
  return settlementFailure(settlement) ?? outcomeOf(read, cause);
}

/** The step's outcome from settled evidence: uncertain exposure first, then cancellation, then the verdict. */

/**
 * Calls `invokeNative` once and waits for it. Once the step is told to stop, the call gets `CLEANUP_MS` to return;
 * a call that ignores the abort is `hung`. Telling it to stop is not the same as it having finished.
 */
async function sendOnce<Msg, Tools, Spec, Obj>(
  ports: StepOperationPorts<Msg, Tools, Spec, Obj>,
  nativeRequest: LaneNativeRequest<Msg, Tools, Spec>,
  stop: AbortSignal,
  causeNow: () => Cause | undefined,
): Promise<{ sent: Sent<Msg, Obj> | 'hung'; cause?: Cause }> {
  // Observe the stop before the call starts: an abort fired inside `invokeNative` is never replayed to a late listener.
  let onStop: (() => void) | undefined;
  const stopped = new Promise<'stopped'>((resolve) => {
    if (stop.aborted) {
      resolve('stopped');
      return;
    }
    onStop = () => {
      resolve('stopped');
    };
    stop.addEventListener('abort', onStop, { once: true });
  });
  let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    const call: Promise<Sent<Msg, Obj>> = (async () =>
      ports.invokeNative(nativeRequest))().then(
      (native): Sent<Msg, Obj> => ({ threw: false, native }),
      (): Sent<Msg, Obj> => ({ threw: true }),
    );
    let sent: Sent<Msg, Obj> | 'hung' | 'stopped' = await Promise.race([
      call,
      stopped,
    ]);
    if (sent === 'stopped') {
      const hung = new Promise<'hung'>((resolve) => {
        cleanupTimer = setTimeout(() => {
          resolve('hung');
        }, CLEANUP_MS);
      });
      sent = await Promise.race([call, hung]);
    }
    // A result that arrives after cancellation or expiry is never accepted, whichever promise won the race.
    const cause = causeNow();
    return { sent, ...(cause && { cause }) };
  } finally {
    clearTimeout(cleanupTimer);
    if (onStop !== undefined) {
      stop.removeEventListener('abort', onStop);
    }
  }
}
