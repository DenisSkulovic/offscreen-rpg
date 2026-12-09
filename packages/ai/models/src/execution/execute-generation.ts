import { isDeepStrictEqual } from 'node:util';

// Guarded generation lane: one physical send per authorized step (`stepOperation`). Provider-neutral: no SDK
// import, no permit, no money arithmetic. Every external fact (financial disposition, reservation,
// authorization) arrives through a port. The owner opens and closes the operation, not this lane; admission,
// fencing, attempt identity and every count or money cap belong to the ports' owners (Usage and the consumer).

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

/** Counted only when finite, nonnegative and a safe integer; anything else is unresolved, never zero. */
function observedQuantity(q: unknown): q is number {
  return typeof q === 'number' && Number.isSafeInteger(q) && q >= 0;
}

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

export type LaneJson =
  | null
  | boolean
  | number
  | string
  | readonly LaneJson[]
  | { readonly [key: string]: LaneJson };

/** Structural match of record section 3.2 `StepRequest`, generic over the native message type. */
export interface LaneStepRequest<Msg> {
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

export interface LaneProposalCall {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: LaneJson;
}

/** Structural match of record section 3.2 `StepObservation`. */
export type LaneStepObservation<Msg, Obj> =
  | {
      readonly kind: 'answer';
      readonly text?: string;
      readonly object?: Obj;
      readonly responseMessages: readonly Msg[];
    }
  | {
      readonly kind: 'proposals';
      readonly calls: readonly LaneProposalCall[];
      readonly responseMessages: readonly Msg[];
    }
  | {
      readonly kind: 'refused' | 'failed' | 'unknown' | 'cancelled';
      readonly code: string;
    };

export type LaneQuantity =
  | { readonly state: 'known'; readonly value: number }
  | { readonly state: 'absent' }
  | { readonly state: 'unresolved' };
export type LaneCost =
  | { readonly state: 'known'; readonly value: string }
  | { readonly state: 'absent' }
  | { readonly state: 'unresolved' };

export interface LaneToolCall {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: unknown;
  readonly providerExecuted?: boolean;
  readonly dynamic?: boolean;
  readonly invalid?: boolean;
}
export interface LanePart {
  readonly type: string;
  readonly text?: string;
  readonly providerExecuted?: boolean;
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
/** Provider-reported token counts. A count the provider did not report is absent, never zero. */
export interface LaneTokens {
  readonly input?: number;
  readonly output?: number;
}
interface LaneNativeBase {
  readonly tokens?: LaneTokens;
  readonly quantity: LaneQuantity;
  readonly cost: LaneCost;
  readonly cleanup: 'confirmed' | 'unconfirmed';
}
export type LaneNativeResult<Msg, Obj> =
  | (LaneNativeBase & {
      readonly kind: 'ok';
      readonly finishReason: string;
      readonly toolCalls: readonly LaneToolCall[];
      readonly content: readonly LanePart[];
      readonly responseMessages: readonly Msg[];
      readonly object?: Obj;
    })
  | (LaneNativeBase & { readonly kind: 'error'; readonly transient: boolean });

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

function isLaneJson(value: unknown, depth = 0): value is LaneJson {
  if (depth > 32) {
    return false;
  }
  if (value === null) {
    return true;
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every((v) => isLaneJson(v, depth + 1));
  }
  if (typeof value === 'object') {
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return false;
    }
    return Object.values(value).every((v) => isLaneJson(v, depth + 1));
  }
  return false;
}

function sanitizeQuantity(q: unknown): LaneQuantity {
  if (typeof q !== 'object' || q === null || !('state' in q)) {
    return { state: 'unresolved' };
  }
  if (q.state === 'absent') {
    return { state: 'absent' };
  }
  if (q.state === 'known' && 'value' in q && observedQuantity(q.value)) {
    return { state: 'known', value: q.value };
  }
  return { state: 'unresolved' };
}
function sanitizeCost(c: unknown): LaneCost {
  if (typeof c !== 'object' || c === null || !('state' in c)) {
    return { state: 'unresolved' };
  }
  if (c.state === 'absent') {
    return { state: 'absent' };
  }
  if (c.state === 'known' && 'value' in c && typeof c.value === 'string') {
    return { state: 'known', value: c.value };
  }
  return { state: 'unresolved' };
}

/** Reads assistant tool-call ids from native response messages; undefined = result/approval present. */
function responseCallIds(
  messages: readonly unknown[],
): { id: string; name: unknown }[] | undefined {
  const calls: { id: string; name: unknown }[] = [];
  for (const message of messages) {
    if (typeof message !== 'object' || message === null) {
      return undefined;
    }
    const role: unknown = 'role' in message ? message.role : undefined;
    if (role === 'tool') {
      return undefined;
    }
    const content: unknown = 'content' in message ? message.content : undefined;
    if (!Array.isArray(content)) {
      continue;
    }
    for (const part of content as readonly unknown[]) {
      if (typeof part !== 'object' || part === null || !('type' in part)) {
        return undefined;
      }
      if (part.type === 'tool-call') {
        if (
          !('toolCallId' in part) ||
          typeof part.toolCallId !== 'string' ||
          ('providerExecuted' in part && part.providerExecuted === true)
        ) {
          return undefined;
        }
        calls.push({
          id: part.toolCallId,
          name: 'toolName' in part ? part.toolName : undefined,
        });
      } else if (
        part.type === 'tool-result' ||
        part.type === 'tool-error' ||
        part.type === 'tool-approval-request' ||
        part.type === 'tool-approval-response'
      ) {
        return undefined;
      }
    }
  }
  return calls;
}

/**
 * Exactly `{ openrouter: { reasoning_details: [] } }`: the only continuation state the lane qualifies. The value
 * comes from the SDK's parse of provider JSON and is stored and replayed as JSON, so it must be plain data.
 * `isDeepStrictEqual` also refuses extra own enumerable keys (undefined-valued, symbol-keyed or `toJSON`) and
 * non-plain prototypes, which `JSON.stringify` would hide. Non-enumerable properties are neither stored nor
 * replayed. A throwing accessor rejects inside `continuationQualified`.
 */
const isContinuationMarker = (value: unknown): boolean =>
  isDeepStrictEqual(value, { openrouter: { reasoning_details: [] } });
const present = (o: object, k: string): unknown =>
  k in o ? (o as Record<string, unknown>)[k] : undefined;

/**
 * True only when the native response carries no provider continuation state beyond the exact
 * empty OpenRouter marker on a tool-call part that the trusted native `content` corroborates.
 * Never throws: a throwing getter or any malformed shape is a rejection.
 */
function continuationQualified(
  messages: readonly unknown[],
  content: readonly unknown[],
): boolean {
  try {
    const marked = new Set<string>();
    for (const message of messages) {
      if (typeof message !== 'object' || message === null) {
        return false;
      }
      if (present(message, 'providerOptions') !== undefined) {
        return false;
      }
      if (present(message, 'providerMetadata') !== undefined) {
        return false;
      }
      const parts: unknown = present(message, 'content');
      if (!Array.isArray(parts)) {
        continue;
      }
      for (const part of parts as readonly unknown[]) {
        if (typeof part !== 'object' || part === null) {
          return false;
        }
        const type = present(part, 'type');
        const options = present(part, 'providerOptions');
        const metadata = present(part, 'providerMetadata');
        if (type === 'text') {
          if (options !== undefined || metadata !== undefined) {
            return false;
          }
        } else if (type === 'tool-call') {
          if (options !== undefined && !isContinuationMarker(options)) {
            return false;
          }
          if (metadata !== undefined && !isContinuationMarker(metadata)) {
            return false;
          }
          if (options !== undefined || metadata !== undefined) {
            const id = present(part, 'toolCallId');
            if (typeof id !== 'string') {
              return false;
            }
            marked.add(id);
          }
        } else {
          return false;
        }
      }
    }
    for (const id of marked) {
      const match = content.some(
        (p) =>
          typeof p === 'object' &&
          p !== null &&
          present(p, 'type') === 'tool-call' &&
          present(p, 'toolCallId') === id &&
          isContinuationMarker(present(p, 'providerMetadata')),
      );
      if (!match) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/** What the lane made of one native result. `unknown` is an exposure the lane cannot classify. */
type LaneVerdict<Msg, Obj> =
  | {
      readonly kind: 'accepted';
      readonly observation: LaneStepObservation<Msg, Obj>;
    }
  | {
      readonly kind: 'rejected';
      readonly outcome: 'failed' | 'refused';
      readonly code: string;
    }
  | { readonly kind: 'error'; readonly code: string }
  | { readonly kind: 'unknown'; readonly code: string };

function classifyNative<Msg, Obj>(
  request: LaneStepRequest<Msg>,
  native: Extract<LaneNativeResult<Msg, Obj>, { kind: 'ok' }>,
): LaneVerdict<Msg, Obj> {
  const reject = (code: string, outcome: 'failed' | 'refused' = 'failed') =>
    ({ kind: 'rejected', outcome, code }) as const;
  const calls = native.toolCalls;
  if (
    request.finalOnly &&
    (calls.length > 0 || native.finishReason === 'tool-calls')
  ) {
    return reject('final-only-proposal', 'refused');
  }
  for (const part of native.content) {
    if (part.providerExecuted === true) {
      return reject('provider-executed');
    }
    if (
      part.type !== 'text' &&
      part.type !== 'reasoning' &&
      part.type !== 'tool-call'
    ) {
      return reject('unsupported-content');
    }
  }
  const ids = responseCallIds(native.responseMessages);
  if (ids === undefined) {
    return reject('unsupported-response');
  }
  if (!continuationQualified(native.responseMessages, native.content)) {
    return reject('unsupported-continuation-state');
  }
  if (native.finishReason === 'stop') {
    if (calls.length > 0 || ids.length > 0) {
      return reject('calls-on-stop');
    }
    if (native.content.some((p) => p.type === 'tool-call')) {
      return reject('calls-on-stop');
    }
    if (request.terminal === 'object') {
      return native.object === undefined
        ? reject('object-missing')
        : {
            kind: 'accepted',
            observation: {
              kind: 'answer',
              object: native.object,
              responseMessages: native.responseMessages,
            },
          };
    }
    const text = native.content
      .filter((p) => p.type === 'text')
      .map((p) => p.text ?? '')
      .join('');
    return text === ''
      ? reject('empty-answer')
      : {
          kind: 'accepted',
          observation: {
            kind: 'answer',
            text,
            responseMessages: native.responseMessages,
          },
        };
  }
  if (native.finishReason !== 'tool-calls') {
    return reject('unexpected-finish');
  }
  if (calls.length === 0) {
    return reject('no-tool-calls');
  }
  const exposed = new Set(request.exposure);
  const seen = new Set<string>();
  const proposals: LaneProposalCall[] = [];
  for (const call of calls) {
    if (call.providerExecuted === true) {
      return reject('provider-executed');
    }
    if (call.dynamic === true || call.invalid === true) {
      return reject('invalid-input');
    }
    if (typeof call.toolCallId !== 'string' || call.toolCallId === '') {
      return reject('invalid-call');
    }
    if (seen.has(call.toolCallId)) {
      return reject('duplicate-call-id');
    }
    seen.add(call.toolCallId);
    if (typeof call.toolName !== 'string' || !exposed.has(call.toolName)) {
      return reject('unknown-tool');
    }
    if (!isLaneJson(call.input)) {
      return reject('invalid-input');
    }
    proposals.push({
      toolCallId: call.toolCallId,
      toolName: call.toolName,
      input: call.input,
    });
  }
  const partIds = native.content.filter((p) => p.type === 'tool-call').length;
  if (
    ids.length !== proposals.length ||
    partIds !== proposals.length ||
    !ids.every((r) => {
      const mine = proposals.find((p) => p.toolCallId === r.id);
      return mine !== undefined && mine.toolName === r.name;
    })
  ) {
    return reject('response-mismatch');
  }
  return {
    kind: 'accepted',
    observation: {
      kind: 'proposals',
      calls: proposals,
      responseMessages: native.responseMessages,
    },
  };
}

type Obs<Msg, Obj> = LaneStepObservation<Msg, Obj>;
type Cause = 'caller-abort' | 'deadline-exhausted';
type Sent<Msg, Obj> =
  | { readonly threw: false; readonly native: LaneNativeResult<Msg, Obj> }
  | { readonly threw: true };

const stepFailure = (
  kind: 'refused' | 'failed' | 'unknown' | 'cancelled',
  code: string,
): { readonly kind: typeof kind; readonly code: string } => ({ kind, code });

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

type Read<Msg, Obj> = ReturnType<typeof readResult<Msg, Obj>>;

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
function outcomeOf<Msg, Obj>(
  read: Read<Msg, Obj>,
  cause: Cause | undefined,
): Obs<Msg, Obj> {
  const { verdict } = read;
  if (verdict.kind === 'unknown') {
    return stepFailure('unknown', verdict.code);
  }
  if (read.quantity.state !== 'known') {
    return stepFailure('unknown', 'quantity-invalid');
  }
  if (read.cleanup === 'unconfirmed') {
    return stepFailure('unknown', 'cleanup-unconfirmed');
  }
  if (cause !== undefined) {
    return stepFailure(
      cause === 'caller-abort' ? 'cancelled' : 'failed',
      cause,
    );
  }
  if (verdict.kind === 'error') {
    return stepFailure('failed', verdict.code);
  }
  if (verdict.kind === 'rejected') {
    return stepFailure(verdict.outcome, verdict.code);
  }
  return verdict.observation;
}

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

/** Reads one native result into a verdict and the observed quantity, cost and cleanup. Absent is never zero. */
function readResult<Msg, Obj>(
  request: LaneStepRequest<Msg>,
  sent: Sent<Msg, Obj> | 'hung',
): {
  verdict: LaneVerdict<Msg, Obj>;
  quantity: LaneQuantity;
  cost: LaneCost;
  cleanup: 'confirmed' | 'unconfirmed';
} {
  // A throw, a hang or a malformed result after a send is an unresolved exposure, never a rejected step.
  const unresolved = (code: string) =>
    ({
      verdict: { kind: 'unknown', code },
      quantity: { state: 'unresolved' },
      cost: { state: 'unresolved' },
      cleanup: 'unconfirmed',
    }) as const;
  if (sent === 'hung') {
    return unresolved('native-hung');
  }
  if (sent.threw) {
    return unresolved('native-threw');
  }
  const native = sent.native;
  try {
    const observed = {
      quantity: sanitizeQuantity(native.quantity),
      cost: sanitizeCost(native.cost),
      cleanup: native.cleanup === 'confirmed' ? 'confirmed' : 'unconfirmed',
    } as const;
    if (native.kind === 'error') {
      const code = native.transient ? 'transient' : 'native-error';
      return { ...observed, verdict: { kind: 'error', code } };
    }
    if (
      !Array.isArray(native.toolCalls) ||
      !Array.isArray(native.content) ||
      !Array.isArray(native.responseMessages)
    ) {
      throw new TypeError('malformed native result');
    }
    return { ...observed, verdict: classifyNative(request, native) };
  } catch {
    return unresolved('native-malformed');
  }
}
