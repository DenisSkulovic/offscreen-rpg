// Private logical owner loop shared by complete and streamed generation (LLM-D01-01 T01).
// Provider-neutral: no SDK import, no permit, no money arithmetic. Every external fact
// (financial disposition, reservation, authorization, close) arrives through a fixture-supplied
// port. The module is intentionally not exported from `src/index.ts` (no public entrypoint before C01).

import type { PreviewHandoff } from './preview-handoff.js';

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

export type TerminalReason =
  | 'denied'
  | 'rejected'
  | 'failed'
  | 'cancelled'
  | 'deadline'
  | 'limit'
  | 'unresolved-effect'
  | 'settlement-unconfirmed'
  | 'settled-held'
  | 'result-unavailable'
  | 'cleanup-unconfirmed';

export type ObservationReason =
  'existing' | 'open-conflict' | 'open-unconfirmed' | 'observation-unavailable';

export type TaskOutcome<T> =
  | {
      readonly kind: 'observation-only';
      readonly taskId: string;
      readonly operationId?: string;
      readonly reason: ObservationReason;
      readonly status?: string;
    }
  | {
      readonly kind: 'accepted';
      readonly taskId: string;
      readonly operationId?: string;
      readonly logicalAttemptId: string;
      readonly candidate: T;
      readonly previewAttempted: boolean;
    }
  | {
      readonly kind: 'terminal';
      readonly taskId: string;
      readonly operationId?: string;
      readonly reason: TerminalReason;
      readonly code: string;
      readonly financial: FinancialDisposition;
      readonly logicalAttemptId?: string;
      readonly previewAttempted: boolean;
    };

/** Time source. `sleep` resolves true when elapsed and false when aborted; it never rejects. */
export interface GenerationClock {
  wallNow(): number;
  monoNow(): number;
  sleep(ms: number, signal: AbortSignal): Promise<boolean>;
}

/** Trusted, finite, never-reset limits. All counts are positive safe integers, times are ms. */
export interface GenerationPolicy {
  readonly deadlineAt: number;
  readonly marginMs: number;
  readonly attemptCapMs: number;
  readonly maxLogicalAttempts: number;
  readonly maxPhysicalOrdinals: number;
  readonly quantityCeiling: number;
  readonly quantityPerAttempt: number;
  readonly backoffBaseMs: number;
  readonly backoffMaxMs: number;
  readonly maxRetryAfterMs: number;
  readonly cleanupMs: number;
  readonly maxPreviewCount: number;
  readonly maxPreviewBytes: number;
}

export interface AttemptRef {
  readonly taskId: string;
  readonly logicalAttemptId: string;
  readonly logicalOrdinal: number;
  readonly physicalOrdinal: number;
}

export interface PreviewChunk<P> {
  readonly taskId: string;
  readonly logicalAttemptId: string;
  /** Text deltas append within an attempt; structured snapshots replace the earlier snapshot. */
  readonly mode: 'append' | 'replace';
  readonly value: P;
}

export interface GenerateInput<P> {
  readonly attempt: AttemptRef;
  readonly signal: AbortSignal;
  /** Remaining time for this attempt, already net of the safety margin and the attempt cap. */
  readonly budgetMs: number;
  /** Fixed trusted failure code from the previous settled-invalid attempt, if any. */
  readonly correction?: string;
  /**
   * O(1) offer to the preview handoff. True while generation may continue, including after preview
   * is off; false only for a deadline, a caller abort or a cleanup stop, where the attempt should end.
   */
  readonly emitPreview: (
    mode: 'append' | 'replace',
    value: P,
  ) => Promise<boolean>;
}

interface AttemptBase {
  readonly cleanup: 'confirmed' | 'unconfirmed';
  /** Generated/billed-unit quantity observed for this attempt, counted against the ceiling. */
  readonly quantity: number;
}
export type AttemptResult<T> =
  | (AttemptBase & { readonly kind: 'candidate'; readonly value: T })
  | (AttemptBase & { readonly kind: 'invalid'; readonly code: string })
  | (AttemptBase & { readonly kind: 'incomplete'; readonly code: string })
  | (AttemptBase & {
      readonly kind: 'transient';
      readonly retryAfterMs?: number;
    })
  | (AttemptBase & { readonly kind: 'failed'; readonly code: string })
  | (AttemptBase & { readonly kind: 'interrupted'; readonly code: string })
  | (AttemptBase & { readonly kind: 'unavailable' });

export type OpenResult =
  | { readonly kind: 'opened'; readonly operationId?: string }
  | { readonly kind: 'existing'; readonly operationId?: string }
  | { readonly kind: 'open-conflict'; readonly operationId?: string }
  | { readonly kind: 'open-unconfirmed' }
  | { readonly kind: 'denied'; readonly noEffect: boolean };

export type SemanticVerdict =
  { readonly valid: true } | { readonly valid: false; readonly code: string };
export type SettlementResult =
  FinancialDisposition | { readonly kind: 'ack-unknown' };

export interface GenerationPorts<T, P> {
  readonly clock: GenerationClock;
  random(): number;
  openTask(): Promise<OpenResult>;
  /** Read-only projection for a nonowner. Never mutates, never acquires custody. */
  inspectTask?(): Promise<string | undefined>;
  reserveAttempt(
    attempt: AttemptRef,
  ): Promise<'reserved' | 'denied' | 'unknown'>;
  authorizeDispatch(
    attempt: AttemptRef,
  ): Promise<'authorized' | 'denied' | 'unknown'>;
  generateOne(input: GenerateInput<P>): Promise<AttemptResult<T>>;
  /** Fixture-modeled financial disposition of one attempt. Not a permit, not arithmetic. */
  settleAttempt(
    attempt: AttemptRef,
    result: AttemptResult<T>,
  ): Promise<SettlementResult>;
  validateSemantics?(value: T): SemanticVerdict;
  closeTask(reason: string): Promise<'closed' | 'conflict' | 'unknown'>;
  /** Optional bounded preview handoff. Preview never stops, fails or delays the funded generation (LWP §8). */
  preview?: PreviewHandoff<PreviewChunk<P>>;
}

type StopReason = 'denied' | 'failed' | 'cancelled' | 'deadline' | 'limit';
interface Stop {
  readonly reason: StopReason;
  readonly code: string;
}
type Draft<T> =
  | {
      readonly kind: 'accepted';
      readonly candidate: T;
      readonly attemptId: string;
      readonly financial: FinancialDisposition;
    }
  | {
      readonly kind: 'terminal';
      readonly reason: TerminalReason;
      readonly code: string;
      readonly financial: FinancialDisposition;
      readonly attemptId?: string;
    };

const NOT_SENT: FinancialDisposition = Object.freeze({
  kind: 'not-sent',
  acknowledged: true,
});
/** Counted only when finite, nonnegative and a safe integer; anything else is unresolved, never zero. */
function observedQuantity(q: unknown): q is number {
  return typeof q === 'number' && Number.isSafeInteger(q) && q >= 0;
}
/** Marks a result whose quantity was never observed (thrown or cleanup-timeout); fails observedQuantity. */
const UNOBSERVED_QUANTITY = Number.NaN;

const NEVER: Promise<never> = new Promise<never>(() => undefined);

function assertPolicy(policy: GenerationPolicy): void {
  const counts = [
    policy.maxLogicalAttempts,
    policy.maxPhysicalOrdinals,
    policy.quantityCeiling,
    policy.quantityPerAttempt,
    policy.maxPreviewCount,
    policy.maxPreviewBytes,
  ];
  const times = [
    policy.attemptCapMs,
    policy.backoffBaseMs,
    policy.backoffMaxMs,
    policy.maxRetryAfterMs,
    policy.cleanupMs,
  ];
  const valid =
    counts.every((n) => Number.isSafeInteger(n) && n > 0) &&
    times.every((n) => Number.isFinite(n) && n > 0) &&
    Number.isFinite(policy.deadlineAt) &&
    Number.isFinite(policy.marginMs) &&
    policy.marginMs >= 0 &&
    policy.quantityPerAttempt <= policy.quantityCeiling &&
    policy.backoffBaseMs <= policy.backoffMaxMs;
  if (!valid) {
    throw new RangeError('invalid generation policy');
  }
}

async function settled<R>(work: () => Promise<R>, fallback: R): Promise<R> {
  try {
    return await work();
  } catch {
    return fallback;
  }
}

function previewSize(value: unknown): number {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return new TextEncoder().encode(text ?? '').length;
}

export async function executeGeneration<T, P>(
  taskId: string,
  policy: GenerationPolicy,
  ports: GenerationPorts<T, P>,
  signal: AbortSignal,
): Promise<TaskOutcome<T>> {
  assertPolicy(policy);
  const { clock } = ports;

  // One monotonic deadline derived once from the wall deadline; clock rollback cannot add time.
  const monoDeadline = clock.monoNow() + (policy.deadlineAt - clock.wallNow());
  const remaining = (): number =>
    Math.min(
      policy.deadlineAt - clock.wallNow(),
      monoDeadline - clock.monoNow(),
    );

  // Nonowner paths and refusals before ownership never reach reserve/authorize/send/close/release.
  if (signal.aborted || remaining() <= 0) {
    return {
      kind: 'observation-only',
      taskId,
      reason: 'observation-unavailable',
    };
  }
  const opened = await settled<OpenResult>(() => ports.openTask(), {
    kind: 'open-unconfirmed',
  });
  if (opened.kind === 'denied') {
    if (opened.noEffect) {
      return {
        kind: 'terminal',
        taskId,
        reason: 'denied',
        code: 'open-denied',
        financial: NOT_SENT,
        previewAttempted: false,
      };
    }
    return {
      kind: 'observation-only',
      taskId,
      reason: 'observation-unavailable',
    };
  }
  if (opened.kind !== 'opened') {
    const status =
      ports.inspectTask === undefined
        ? undefined
        : await settled(() => ports.inspectTask!(), undefined);
    return {
      kind: 'observation-only',
      taskId,
      reason: opened.kind,
      ...('operationId' in opened && opened.operationId !== undefined
        ? { operationId: opened.operationId }
        : {}),
      ...(status === undefined ? {} : { status }),
    };
  }
  const operationId = opened.operationId;
  const ownerId = {
    taskId,
    ...(operationId === undefined ? {} : { operationId }),
  };

  // ---- fresh acknowledged owner scope ----
  const ctl = new AbortController();
  let stop: Stop | undefined;
  const setStop = (reason: StopReason, code: string): void => {
    stop ??= { reason, code };
    ctl.abort();
  };
  const onCallerAbort = (): void => setStop('cancelled', 'caller-abort');
  signal.addEventListener('abort', onCallerAbort, { once: true });

  let previewAttempted = false;
  let previewCount = 0;
  let previewBytes = 0;
  let cleanupUnconfirmed = false;
  const counters = { logical: 0, physical: 0, quantity: 0, transients: 0 };
  let lastFinancial: FinancialDisposition = NOT_SENT;
  let currentAttemptId: string | undefined;

  const terminal = (
    reason: TerminalReason,
    code: string,
    financial: FinancialDisposition = lastFinancial,
  ): Draft<T> => ({
    kind: 'terminal',
    reason,
    code,
    financial,
    ...(currentAttemptId === undefined ? {} : { attemptId: currentAttemptId }),
  });
  const stopped = (financial?: FinancialDisposition): Draft<T> | undefined =>
    stop === undefined
      ? undefined
      : terminal(stop.reason, stop.code, financial);

  let previewOff = false;
  const emit = async (
    attempt: AttemptRef,
    mode: 'append' | 'replace',
    value: P,
  ): Promise<boolean> => {
    if (stop !== undefined || cleanupUnconfirmed) {
      return false;
    }
    if (remaining() <= 0) {
      setStop('deadline', 'deadline-exhausted');
      return false;
    }
    const handoff = ports.preview;
    if (
      handoff === undefined ||
      previewOff ||
      value === '' ||
      handoff.state() === 'off'
    ) {
      return true;
    }
    const size = previewSize(value);
    if (
      previewCount + 1 > policy.maxPreviewCount ||
      previewBytes + size > policy.maxPreviewBytes
    ) {
      previewOff = true;
      return true;
    }
    // Sticky on offer: a regenerated step could contradict text a developer already saw.
    previewAttempted = true;
    previewCount += 1;
    previewBytes += size;
    handoff.offer(
      { taskId, logicalAttemptId: attempt.logicalAttemptId, mode, value },
      size,
    );
    return true;
  };

  const gate = (): { reason: TerminalReason; code: string } | undefined => {
    if (stop !== undefined) {
      return { reason: stop.reason, code: stop.code };
    }
    if (cleanupUnconfirmed) {
      return { reason: 'cleanup-unconfirmed', code: 'cleanup-unconfirmed' };
    }
    if (remaining() - policy.marginMs <= 0) {
      return { reason: 'deadline', code: 'deadline-exhausted' };
    }
    if (counters.logical >= policy.maxLogicalAttempts) {
      return { reason: 'limit', code: 'logical-cap' };
    }
    if (counters.physical >= policy.maxPhysicalOrdinals) {
      return { reason: 'limit', code: 'physical-cap' };
    }
    if (
      counters.quantity + policy.quantityPerAttempt >
      policy.quantityCeiling
    ) {
      return { reason: 'limit', code: 'quantity-cap' };
    }
    return undefined;
  };

  /** Runs one generation under the attempt cap and the absolute deadline; always settles the work. */
  const runAttempt = async (
    attempt: AttemptRef,
    correction: string | undefined,
  ): Promise<AttemptResult<T>> => {
    const budgetMs = Math.min(
      policy.attemptCapMs,
      remaining() - policy.marginMs,
    );
    const work: Promise<AttemptResult<T>> = (async () =>
      ports.generateOne({
        attempt,
        signal: ctl.signal,
        budgetMs,
        ...(correction === undefined ? {} : { correction }),
        emitPreview: (mode, value) => emit(attempt, mode, value),
      }))().catch((): AttemptResult<T> => ({
      kind: 'interrupted',
      code: 'threw',
      cleanup: 'unconfirmed',
      quantity: UNOBSERVED_QUANTITY,
    }));
    const timer = new AbortController();
    const first = await Promise.race([
      work.then((result) => ({ result })),
      clock
        .sleep(budgetMs, timer.signal)
        .then((fired) => (fired ? { timedOut: true as const } : NEVER)),
    ]);
    timer.abort();
    let result: AttemptResult<T>;
    if ('result' in first) {
      result = first.result;
    } else {
      if (remaining() - policy.marginMs <= 0) {
        setStop('deadline', 'deadline-exhausted');
      } else {
        setStop('failed', 'attempt-timeout');
      }
      const cleanup = new AbortController();
      const raced = await Promise.race([
        work,
        clock
          .sleep(policy.cleanupMs, cleanup.signal)
          .then((fired) => (fired ? ('cap' as const) : NEVER)),
      ]);
      cleanup.abort();
      result =
        raced === 'cap'
          ? {
              kind: 'interrupted',
              code: 'cleanup-timeout',
              cleanup: 'unconfirmed',
              quantity: UNOBSERVED_QUANTITY,
            }
          : raced;
    }
    // Bounded publisher drain: the remainder is dropped and never affects cleanup or the outcome.
    await settled(async () => ports.preview?.drain(), undefined);
    if (result.cleanup === 'unconfirmed') {
      cleanupUnconfirmed = true;
    }
    return result;
  };

  const loop = async (): Promise<Draft<T>> => {
    let correction: string | undefined;
    for (;;) {
      const blocked = gate();
      if (blocked !== undefined) {
        return terminal(blocked.reason, blocked.code);
      }

      counters.logical += 1;
      counters.physical += 1;
      const attempt: AttemptRef = {
        taskId,
        logicalAttemptId: `${taskId}#${counters.logical}`,
        logicalOrdinal: counters.logical,
        physicalOrdinal: counters.physical,
      };
      currentAttemptId = attempt.logicalAttemptId;

      const reserved = await settled(
        () => ports.reserveAttempt(attempt),
        'unknown' as const,
      );
      if (reserved === 'denied') {
        return terminal('denied', 'reservation-denied');
      }
      if (reserved === 'unknown') {
        return terminal('unresolved-effect', 'reserve-unknown', {
          kind: 'unresolved',
          reason: 'reserve-unknown',
        });
      }
      // Reservation is committed but nothing is sent yet; recheck stop and time before authorizing.
      if (remaining() - policy.marginMs <= 0) {
        setStop('deadline', 'deadline-exhausted');
      }
      const openReservation: FinancialDisposition = {
        kind: 'unresolved',
        reason: 'reservation-open',
      };
      const afterReserve = stopped(openReservation);
      if (afterReserve !== undefined) {
        return afterReserve;
      }

      const authorized = await settled(
        () => ports.authorizeDispatch(attempt),
        'unknown' as const,
      );
      if (authorized === 'denied') {
        return terminal('denied', 'authorization-denied', openReservation);
      }
      if (authorized === 'unknown') {
        return terminal('unresolved-effect', 'authorization-unknown', {
          kind: 'unresolved',
          reason: 'authorization-unknown',
        });
      }
      if (remaining() - policy.marginMs <= 0) {
        setStop('deadline', 'deadline-exhausted');
      }
      const afterAuthorize = stopped(openReservation);
      if (afterAuthorize !== undefined) {
        return afterAuthorize;
      }

      const result = await runAttempt(attempt, correction);
      correction = undefined;
      const quantityValid = observedQuantity(result.quantity);
      const priorStop = stop;
      if (quantityValid) {
        counters.quantity += result.quantity;
        if (counters.quantity > policy.quantityCeiling) {
          setStop('limit', 'quantity-overrun');
        }
      } else {
        // Never counted as zero; the attempt still settles first, then the run stops unresolved.
        setStop('failed', 'quantity-invalid');
      }

      const settlement = await settled<SettlementResult>(
        () => ports.settleAttempt(attempt, result),
        {
          kind: 'ack-unknown',
        },
      );
      if (settlement.kind === 'ack-unknown') {
        return terminal('settlement-unconfirmed', 'settlement-ack-unknown', {
          kind: 'unresolved',
          reason: 'commit-unknown',
        });
      }
      const financial = settlement;
      lastFinancial = financial;
      // Observed terminal results contradict a positive no-send claim.
      const observedTerminal =
        result.kind === 'candidate' ||
        result.kind === 'invalid' ||
        result.kind === 'incomplete';
      if (financial.kind === 'unresolved') {
        return terminal('unresolved-effect', financial.reason, financial);
      }
      if (financial.kind === 'settled-held') {
        return terminal('settled-held', financial.reason, financial);
      }
      if (!quantityValid) {
        const unresolved: FinancialDisposition = {
          kind: 'unresolved',
          reason: 'possibly-dispatched',
        };
        // An earlier stop or unconfirmed cleanup keeps its reason; the exposure is still unresolved.
        if (priorStop !== undefined) {
          return terminal(priorStop.reason, priorStop.code, unresolved);
        }
        if (cleanupUnconfirmed) {
          return terminal(
            'cleanup-unconfirmed',
            'cleanup-unconfirmed',
            unresolved,
          );
        }
        return terminal('unresolved-effect', 'quantity-invalid', unresolved);
      }
      if (financial.kind === 'not-sent' && observedTerminal) {
        return terminal('unresolved-effect', 'contradictory-evidence', {
          kind: 'unresolved',
          reason: 'contradictory-evidence',
        });
      }
      // Sticky stop, then unconfirmed cleanup, override any later valid text.
      const afterSettle = stopped(financial);
      if (afterSettle !== undefined) {
        return afterSettle;
      }
      if (cleanupUnconfirmed) {
        return terminal(
          'cleanup-unconfirmed',
          'cleanup-unconfirmed',
          financial,
        );
      }
      if (result.kind === 'unavailable') {
        return terminal('result-unavailable', 'result-unavailable', financial);
      }

      // Regeneration is only for settled-compatible, originally eligible invalid results before any preview.
      let invalidCode: string | undefined;
      if (result.kind === 'invalid') {
        invalidCode = result.code;
      }
      if (result.kind === 'candidate') {
        const verdict = await settled<SemanticVerdict | 'threw'>(
          async () =>
            ports.validateSemantics?.(result.value) ?? { valid: true },
          'threw',
        );
        if (verdict === 'threw') {
          return terminal('failed', 'validator-failed', financial);
        }
        if (verdict.valid) {
          if (financial.kind !== 'settled-compatible') {
            return terminal('unresolved-effect', 'contradictory-evidence', {
              kind: 'unresolved',
              reason: 'contradictory-evidence',
            });
          }
          return {
            kind: 'accepted',
            candidate: result.value,
            attemptId: attempt.logicalAttemptId,
            financial,
          };
        }
        invalidCode = verdict.code;
      }
      if (invalidCode !== undefined) {
        if (previewAttempted || gate() !== undefined) {
          return terminal('rejected', invalidCode, financial);
        }
        correction = invalidCode;
        continue;
      }
      if (result.kind === 'incomplete') {
        return terminal('rejected', result.code, financial);
      }
      if (result.kind === 'failed') {
        return terminal('failed', result.code, financial);
      }
      if (result.kind !== 'transient') {
        return terminal(
          'failed',
          result.kind === 'interrupted' ? result.code : 'unclassified',
          financial,
        );
      }

      // After authorization a not-sent transient is an unreleased exposure; never resend.
      if (financial.kind === 'not-sent') {
        return terminal('unresolved-effect', 'authorization-unreleased', {
          kind: 'unresolved',
          reason: 'possibly-dispatched',
        });
      }
      // transient: settled-compatible, no preview, bounded abortable backoff.
      if (previewAttempted) {
        return terminal('failed', 'transient-after-preview', financial);
      }
      counters.transients += 1;
      const hint = result.retryAfterMs;
      const validHint =
        hint !== undefined &&
        Number.isFinite(hint) &&
        hint >= 0 &&
        hint <= policy.maxRetryAfterMs
          ? hint
          : 0;
      const exponential = Math.min(
        policy.backoffMaxMs,
        policy.backoffBaseMs * 2 ** (counters.transients - 1),
      );
      const delay = Math.max(
        validHint,
        exponential * (0.5 + 0.5 * ports.random()),
      );
      if (delay + policy.marginMs >= remaining()) {
        return terminal('deadline', 'retry-after-exceeds-remaining', financial);
      }
      if (!(await clock.sleep(delay, ctl.signal))) {
        const aborted = stopped(financial);
        if (aborted !== undefined) {
          return aborted;
        }
      }
    }
  };

  let draft: Draft<T>;
  try {
    draft = await loop();
  } catch {
    draft = terminal('failed', 'unexpected-error', {
      kind: 'unresolved',
      reason: 'possibly-dispatched',
    });
  }

  // Owner-only idempotent closure on every exit; never uses the caller's signal as authority to skip.
  const closeReason = draft.kind === 'accepted' ? 'accepted' : draft.reason;
  let closed = await settled(
    () => ports.closeTask(closeReason),
    'unknown' as const,
  );
  if (closed === 'unknown') {
    closed = await settled(
      () => ports.closeTask(closeReason),
      'unknown' as const,
    );
  }
  signal.removeEventListener('abort', onCallerAbort);

  const preview = previewAttempted;
  if (draft.kind === 'accepted') {
    let blocked: { reason: TerminalReason; code: string } | undefined;
    if (closed !== 'closed') {
      blocked = {
        reason: 'failed',
        code: closed === 'conflict' ? 'close-conflict' : 'close-unconfirmed',
      };
    } else if (stop !== undefined) {
      blocked = { reason: stop.reason, code: stop.code };
    } else if (signal.aborted) {
      blocked = { reason: 'cancelled', code: 'caller-abort' };
    } else if (remaining() <= 0) {
      blocked = { reason: 'deadline', code: 'deadline-exhausted' };
    } else if (cleanupUnconfirmed) {
      blocked = { reason: 'cleanup-unconfirmed', code: 'cleanup-unconfirmed' };
    }
    if (blocked === undefined) {
      return {
        kind: 'accepted',
        ...ownerId,
        logicalAttemptId: draft.attemptId,
        candidate: draft.candidate,
        previewAttempted: preview,
      };
    }
    return {
      kind: 'terminal',
      ...ownerId,
      reason: blocked.reason,
      code: blocked.code,
      financial: draft.financial,
      logicalAttemptId: draft.attemptId,
      previewAttempted: preview,
    };
  }
  return {
    kind: 'terminal',
    ...ownerId,
    reason: draft.reason,
    code: draft.code,
    financial: draft.financial,
    ...(draft.attemptId === undefined
      ? {}
      : { logicalAttemptId: draft.attemptId }),
    previewAttempted: preview,
  };
}

// ---------------------------------------------------------------------------------------------
// Proposal lane (AGF-01 T01). One owner context, many logical steps; one physical send per step.
// Ordinals, caps, the deadline and sticky stops live in the port record behind `bindStep`, never in
// memory here. The native call is injected (`invokeNative`), so this file keeps zero imports.
// ---------------------------------------------------------------------------------------------

export type LaneJson =
  | null
  | boolean
  | number
  | string
  | readonly LaneJson[]
  | { readonly [key: string]: LaneJson };

/** Exact-Run executor identity, taken from trusted runtime metadata, never from request data. */
export interface LaneExecutor {
  readonly namespace?: string;
  readonly workflowId?: string;
  readonly runId?: string;
}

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
  readonly remaining?: {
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

/** Attempt identity passed to the ports; `lease` is the executor-bound token returned by `bindStep`. */
export interface LaneAttempt extends AttemptRef {
  readonly lease: string;
}
export type LaneDenial =
  'executor' | 'sticky-stop' | 'in-flight' | 'duplicate' | 'limit' | 'closed';
export type LaneBinding =
  | {
      readonly kind: 'bound';
      /** Recorded at open; authoritative over any policy a later call passes. */
      readonly policy: GenerationPolicy;
      readonly logicalOrdinal: number;
      readonly physicalOrdinal: number;
      /** Cumulative counted quantity before this attempt. */
      readonly quantity: number;
      readonly lease: string;
    }
  | { readonly kind: 'denied'; readonly reason: LaneDenial }
  | { readonly kind: 'unknown' };

/** What the lane tells the disposition port about one attempt. Absent is never zero. */
export interface LaneObservation {
  /** False when `invokeNative` was never called for this bound attempt. */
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

export interface ProposalLanePorts<Msg, Tools, Spec, Obj> extends Pick<
  GenerationPorts<unknown, unknown>,
  | 'clock'
  | 'openTask'
  | 'inspectTask'
  | 'reserveAttempt'
  | 'authorizeDispatch'
  | 'closeTask'
> {
  /** Frozen schema-only tool subset for the exposure names, or undefined when a name is unknown. */
  selectTools(exposure: readonly string[]): Tools | undefined;
  /** Native structured-output specification for `terminal: 'object'`. */
  readonly outputSpec?: Spec;
  /** Atomic, serialized, executor-fenced transition; see the lane port contract. */
  bindStep(
    operationId: string,
    executor: LaneExecutor,
    logicalAttemptId: string,
  ): Promise<LaneBinding>;
  settleAttempt(
    attempt: LaneAttempt,
    observation: LaneObservation,
  ): Promise<SettlementResult>;
  invokeNative(
    request: LaneNativeRequest<Msg, Tools, Spec>,
    context: {
      readonly attempt: LaneAttempt;
      readonly signal: AbortSignal;
      readonly budgetMs: number;
    },
  ): Promise<LaneNativeResult<Msg, Obj>>;
}

/** The ports one step uses; opening and closing the task belong to the owner. */
export type StepOperationPorts<Msg, Tools, Spec, Obj> = Pick<
  ProposalLanePorts<Msg, Tools, Spec, Obj>,
  | 'clock'
  | 'selectTools'
  | 'outputSpec'
  | 'bindStep'
  | 'reserveAttempt'
  | 'authorizeDispatch'
  | 'invokeNative'
  | 'settleAttempt'
>;

export type ProposalLaneOpen<Msg, Obj> =
  | {
      readonly kind: 'owner';
      readonly operationId: string;
      step(
        request: Omit<LaneStepRequest<Msg>, 'logicalAttemptId'> & {
          readonly logicalAttemptId?: string;
        },
      ): Promise<LaneStepObservation<Msg, Obj>>;
      close(): Promise<'closed' | 'conflict' | 'unknown' | 'refused'>;
    }
  | Extract<
      TaskOutcome<never>,
      { readonly kind: 'observation-only' | 'terminal' }
    >;

function isCompleteExecutor(executor: LaneExecutor | undefined): boolean {
  const e = executor;
  return (
    e !== undefined &&
    e !== null &&
    typeof e.namespace === 'string' &&
    e.namespace !== '' &&
    typeof e.workflowId === 'string' &&
    e.workflowId !== '' &&
    typeof e.runId === 'string' &&
    e.runId !== ''
  );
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

/** Own enumerable data entries of a plain object (no accessors, symbols or exotic prototype). */
function plainEntries(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return undefined;
  }
  if (Object.getOwnPropertySymbols(value).length > 0) {
    return undefined;
  }
  const out: Record<string, unknown> = {};
  for (const [k, d] of Object.entries(
    Object.getOwnPropertyDescriptors(value),
  )) {
    if (!('value' in d) || d.enumerable !== true) {
      return undefined;
    }
    out[k] = d.value;
  }
  return out;
}
function isEmptyPlainArray(value: unknown): boolean {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype
  ) {
    return false;
  }
  const names = Object.getOwnPropertyNames(value);
  return (
    value.length === 0 &&
    names.length === 1 &&
    names[0] === 'length' &&
    Object.getOwnPropertySymbols(value).length === 0
  );
}
/** Exactly `{ openrouter: { reasoning_details: [] } }`: the only continuation state the lane qualifies. */
function isContinuationMarker(value: unknown): boolean {
  const top = plainEntries(value);
  if (
    top === undefined ||
    Object.keys(top).length !== 1 ||
    !('openrouter' in top)
  ) {
    return false;
  }
  const inner = plainEntries(top.openrouter);
  return (
    inner !== undefined &&
    Object.keys(inner).length === 1 &&
    'reasoning_details' in inner &&
    isEmptyPlainArray(inner.reasoning_details)
  );
}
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

type LaneVerdict<Msg, Obj> =
  | {
      readonly kind: 'accepted';
      readonly observation: LaneStepObservation<Msg, Obj>;
    }
  | {
      readonly kind: 'rejected';
      readonly outcome: 'failed' | 'refused';
      readonly code: string;
    };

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

/**
 * Durable entry. Each call is one logical step: local validation, one atomic `bindStep`, then
 * reserve, authorize, exactly one `invokeNative`, `settleAttempt` and classification. A step never
 * resends and never regenerates. The policy and deadline recorded by `bindStep` are authoritative;
 * `request.remaining.deadlineAt` can only shorten the deadline.
 */
export async function stepOperation<Msg, Tools, Spec, Obj>(
  operationId: string,
  executor: LaneExecutor,
  request: LaneStepRequest<Msg>,
  ports: StepOperationPorts<Msg, Tools, Spec, Obj>,
  signal: AbortSignal,
): Promise<LaneStepObservation<Msg, Obj>> {
  type Obs = LaneStepObservation<Msg, Obj>;
  const obs = (
    kind: 'refused' | 'failed' | 'unknown' | 'cancelled',
    code: string,
  ): Obs => ({
    kind,
    code,
  });
  // Local checks first: zero port calls.
  if (!isCompleteExecutor(executor)) {
    return obs('refused', 'executor-incomplete');
  }
  if (
    typeof operationId !== 'string' ||
    operationId === '' ||
    typeof request.logicalAttemptId !== 'string' ||
    request.logicalAttemptId === ''
  ) {
    return obs('refused', 'request-invalid');
  }
  if (signal.aborted) {
    return obs('cancelled', 'caller-abort');
  }
  let tools: Tools | undefined;
  if (!request.finalOnly) {
    tools = await settled(
      async () => ports.selectTools(request.exposure),
      undefined,
    );
    if (tools === undefined) {
      return obs('refused', 'exposure-unknown');
    }
  }
  if (request.terminal === 'object' && ports.outputSpec === undefined) {
    return obs('refused', 'output-spec-missing');
  }

  const bound = await settled<LaneBinding>(
    () => ports.bindStep(operationId, executor, request.logicalAttemptId),
    { kind: 'unknown' },
  );
  if (bound.kind === 'denied') {
    return obs('refused', `bind-${bound.reason}`);
  }
  if (
    bound.kind !== 'bound' ||
    !Number.isSafeInteger(bound.logicalOrdinal) ||
    bound.logicalOrdinal < 1 ||
    !Number.isSafeInteger(bound.physicalOrdinal) ||
    bound.physicalOrdinal < 1 ||
    !observedQuantity(bound.quantity) ||
    typeof bound.lease !== 'string' ||
    bound.lease === ''
  ) {
    return obs('unknown', 'bind-unknown');
  }

  const recorded = bound.policy;
  const attempt: LaneAttempt = {
    taskId: operationId,
    logicalAttemptId: request.logicalAttemptId,
    logicalOrdinal: bound.logicalOrdinal,
    physicalOrdinal: bound.physicalOrdinal,
    lease: bound.lease,
  };
  const { clock } = ports;
  const hint = request.remaining?.deadlineAt;
  let deadlineAt: number;
  try {
    assertPolicy(recorded);
    deadlineAt =
      typeof hint === 'number' && Number.isFinite(hint)
        ? Math.min(recorded.deadlineAt, hint)
        : recorded.deadlineAt;
  } catch {
    deadlineAt = Number.NaN;
  }
  const monoDeadline = clock.monoNow() + (deadlineAt - clock.wallNow());
  const remaining = (): number =>
    Math.min(deadlineAt - clock.wallNow(), monoDeadline - clock.monoNow());

  const unsent = (
    authorized: boolean,
    code: string,
    stop?: string,
  ): LaneObservation => ({
    sent: false,
    authorized,
    result: 'not-sent',
    code,
    quantity: { state: 'absent' },
    cost: { state: 'absent' },
    cleanup: 'confirmed',
    ...(stop === undefined ? {} : { stop }),
  });
  /** Settles a bound attempt that never reached `invokeNative`, then maps to a refusal. */
  const release = async (
    authorized: boolean,
    kind: 'refused' | 'cancelled',
    code: string,
  ): Promise<Obs> => {
    const settlement = await settled<SettlementResult>(
      () =>
        ports.settleAttempt(
          attempt,
          unsent(
            authorized,
            code,
            authorized ? 'authorization-unreleased' : undefined,
          ),
        ),
      { kind: 'ack-unknown' },
    );
    if (settlement.kind === 'ack-unknown') {
      return obs('unknown', 'settlement-ack-unknown');
    }
    if (settlement.kind === 'unresolved') {
      return obs('unknown', settlement.reason);
    }
    if (settlement.kind === 'settled-held') {
      return obs('failed', 'settled-held');
    }
    if (authorized && settlement.kind === 'not-sent') {
      return obs('unknown', 'authorization-unreleased');
    }
    if (settlement.kind === 'settled-compatible') {
      return obs('unknown', 'contradictory-evidence');
    }
    return obs(kind, code);
  };
  const preSendBlock = ():
    { kind: 'refused' | 'cancelled'; code: string } | undefined => {
    if (signal.aborted) {
      return { kind: 'cancelled', code: 'caller-abort' };
    }
    if (!Number.isFinite(deadlineAt)) {
      return { kind: 'refused', code: 'policy-invalid' };
    }
    if (remaining() - recorded.marginMs <= 0) {
      return { kind: 'refused', code: 'deadline-exhausted' };
    }
    return undefined;
  };

  // Caps from the returned record only.
  if (!Number.isFinite(deadlineAt)) {
    return release(false, 'refused', 'policy-invalid');
  }
  if (attempt.logicalOrdinal > recorded.maxLogicalAttempts) {
    return release(false, 'refused', 'logical-cap');
  }
  if (attempt.physicalOrdinal > recorded.maxPhysicalOrdinals) {
    return release(false, 'refused', 'physical-cap');
  }
  if (bound.quantity + recorded.quantityPerAttempt > recorded.quantityCeiling) {
    return release(false, 'refused', 'quantity-cap');
  }
  const early = preSendBlock();
  if (early !== undefined) {
    return release(false, early.kind, early.code);
  }

  const reserved = await settled(
    () => ports.reserveAttempt(attempt),
    'unknown' as const,
  );
  if (reserved === 'unknown') {
    return obs('unknown', 'reserve-unknown');
  }
  if (reserved === 'denied') {
    return release(false, 'refused', 'reservation-denied');
  }
  const afterReserve = preSendBlock();
  if (afterReserve !== undefined) {
    return release(false, afterReserve.kind, afterReserve.code);
  }

  const authorized = await settled(
    () => ports.authorizeDispatch(attempt),
    'unknown' as const,
  );
  if (authorized === 'unknown') {
    return obs('unknown', 'authorization-unknown');
  }
  if (authorized === 'denied') {
    return release(false, 'refused', 'authorization-denied');
  }
  const afterAuthorize = preSendBlock();
  if (afterAuthorize !== undefined) {
    return release(true, afterAuthorize.kind, afterAuthorize.code);
  }

  // ---- exactly one native call ----
  const ctl = new AbortController();
  const budgetMs = Math.min(
    recorded.attemptCapMs,
    remaining() - recorded.marginMs,
  );
  const nativeRequest: LaneNativeRequest<Msg, Tools, Spec> = {
    instructions: request.instructions,
    messages: request.messages,
    toolChoice: request.finalOnly ? 'none' : 'auto',
    ...(tools === undefined ? {} : { tools }),
    ...(request.terminal === 'object' && ports.outputSpec !== undefined
      ? { output: ports.outputSpec }
      : {}),
    abortSignal: ctl.signal,
  };
  type Sent =
    | { readonly threw: false; readonly native: LaneNativeResult<Msg, Obj> }
    | { readonly threw: true };
  const call: Promise<Sent> = (async () =>
    ports.invokeNative(nativeRequest, {
      attempt,
      signal: ctl.signal,
      budgetMs,
    }))().then(
    (native): Sent => ({ threw: false, native }),
    (): Sent => ({ threw: true }),
  );
  let onCallerAbort: (() => void) | undefined;
  const callerAbort = new Promise<'abort'>((resolve) => {
    if (signal.aborted) {
      resolve('abort');
    } else {
      onCallerAbort = () => resolve('abort');
      signal.addEventListener('abort', onCallerAbort, { once: true });
    }
  });
  const timer = new AbortController();
  let cause:
    'caller-abort' | 'attempt-timeout' | 'deadline-exhausted' | undefined;
  let sent: Sent | 'hung';
  try {
    const first = await Promise.race([
      call,
      callerAbort,
      clock
        .sleep(budgetMs, timer.signal)
        .then((fired) => (fired ? ('timeout' as const) : NEVER)),
    ]);
    timer.abort();
    if (first === 'abort' || first === 'timeout') {
      cause =
        first === 'abort'
          ? 'caller-abort'
          : remaining() - recorded.marginMs <= 0
            ? 'deadline-exhausted'
            : 'attempt-timeout';
      ctl.abort();
      const cleanup = new AbortController();
      const raced = await Promise.race([
        call,
        clock
          .sleep(recorded.cleanupMs, cleanup.signal)
          .then((fired) => (fired ? ('cap' as const) : NEVER)),
      ]);
      cleanup.abort();
      sent = raced === 'cap' ? 'hung' : raced;
    } else {
      sent = first;
    }
  } finally {
    if (onCallerAbort !== undefined) {
      signal.removeEventListener('abort', onCallerAbort);
    }
  }

  // Observed state. A throw or a hung call is an unresolved exposure, never zero.
  let quantity: LaneQuantity = { state: 'unresolved' };
  let cost: LaneCost = { state: 'unresolved' };
  let cleanup: 'confirmed' | 'unconfirmed' = 'unconfirmed';
  let verdict:
    | LaneVerdict<Msg, Obj>
    | { kind: 'error'; code: string }
    | { kind: 'unknown'; code: string };
  if (sent === 'hung') {
    verdict = { kind: 'unknown', code: 'native-hung' };
  } else if (sent.threw) {
    verdict = { kind: 'unknown', code: 'native-threw' };
  } else {
    try {
      const native = sent.native;
      quantity = sanitizeQuantity(native.quantity);
      cost = sanitizeCost(native.cost);
      cleanup = native.cleanup === 'confirmed' ? 'confirmed' : 'unconfirmed';
      if (native.kind === 'error') {
        verdict = {
          kind: 'error',
          code: native.transient ? 'transient' : 'native-error',
        };
      } else if (
        !Array.isArray(native.toolCalls) ||
        !Array.isArray(native.content) ||
        !Array.isArray(native.responseMessages)
      ) {
        throw new TypeError('malformed native result');
      } else {
        verdict = classifyNative(request, native);
      }
    } catch {
      // A malformed result after a send is an unresolved exposure, never a rejected step.
      quantity = { state: 'unresolved' };
      cost = { state: 'unresolved' };
      cleanup = 'unconfirmed';
      verdict = { kind: 'unknown', code: 'native-malformed' };
    }
  }
  const quantityValid = quantity.state === 'known';
  const total =
    quantity.state === 'known'
      ? bound.quantity + quantity.value
      : bound.quantity;
  const overrun = quantityValid && total > recorded.quantityCeiling;
  const stopCode =
    cause ??
    (verdict.kind === 'unknown' || cleanup === 'unconfirmed'
      ? 'cleanup-unconfirmed'
      : !quantityValid
        ? 'quantity-invalid'
        : overrun
          ? 'quantity-overrun'
          : undefined);
  const observation: LaneObservation = {
    sent: true,
    authorized: true,
    result:
      cause !== undefined || verdict.kind === 'unknown'
        ? 'interrupted'
        : verdict.kind === 'accepted'
          ? 'accepted'
          : verdict.kind === 'error'
            ? 'error'
            : 'rejected',
    code:
      cause ??
      (verdict.kind === 'accepted'
        ? 'accepted'
        : verdict.kind === 'rejected' ||
            verdict.kind === 'error' ||
            verdict.kind === 'unknown'
          ? verdict.code
          : 'unclassified'),
    quantity,
    cost,
    cleanup,
    ...(stopCode === undefined ? {} : { stop: stopCode }),
  };

  // Settlement always precedes any failure return.
  const settlement = await settled<SettlementResult>(
    () => ports.settleAttempt(attempt, observation),
    { kind: 'ack-unknown' },
  );
  if (settlement.kind === 'ack-unknown') {
    return obs('unknown', 'settlement-ack-unknown');
  }
  if (settlement.kind === 'unresolved') {
    return obs('unknown', settlement.reason);
  }
  if (settlement.kind === 'not-sent') {
    return obs(
      'unknown',
      verdict.kind === 'accepted' || verdict.kind === 'rejected'
        ? 'contradictory-evidence'
        : 'authorization-unreleased',
    );
  }
  if (settlement.kind === 'settled-held') {
    return obs('failed', 'settled-held');
  }
  if (verdict.kind === 'unknown') {
    return obs('unknown', verdict.code);
  }
  if (!quantityValid) {
    return obs('unknown', 'quantity-invalid');
  }
  if (cleanup === 'unconfirmed') {
    return obs('unknown', 'cleanup-unconfirmed');
  }
  if (cause === 'caller-abort') {
    return obs('cancelled', 'caller-abort');
  }
  if (cause !== undefined) {
    return obs('failed', cause);
  }
  if (overrun) {
    return obs('refused', 'quantity-overrun');
  }
  if (verdict.kind === 'error') {
    return obs('failed', verdict.code);
  }
  if (verdict.kind === 'rejected') {
    return obs(verdict.outcome, verdict.code);
  }
  return verdict.observation;
}

/**
 * Opens the owner once. Only an acknowledged `opened` result yields the owner-bound `step`;
 * every other result is the same observation-only or denied outcome as `executeGeneration`.
 * An abort before open is `observation-only` (no owner context, no step, no send).
 */
export async function openProposalLane<Msg, Tools, Spec, Obj>(
  taskId: string,
  policy: GenerationPolicy,
  ports: ProposalLanePorts<Msg, Tools, Spec, Obj>,
  executor: LaneExecutor,
  signal: AbortSignal,
): Promise<ProposalLaneOpen<Msg, Obj>> {
  assertPolicy(policy);
  const { clock } = ports;
  if (!isCompleteExecutor(executor)) {
    return {
      kind: 'terminal',
      taskId,
      reason: 'denied',
      code: 'executor-incomplete',
      financial: NOT_SENT,
      previewAttempted: false,
    };
  }
  const monoDeadline = clock.monoNow() + (policy.deadlineAt - clock.wallNow());
  const remaining = Math.min(
    policy.deadlineAt - clock.wallNow(),
    monoDeadline - clock.monoNow(),
  );
  if (signal.aborted || remaining <= 0) {
    return {
      kind: 'observation-only',
      taskId,
      reason: 'observation-unavailable',
    };
  }
  const opened = await settled<OpenResult>(() => ports.openTask(), {
    kind: 'open-unconfirmed',
  });
  if (opened.kind === 'denied') {
    if (opened.noEffect) {
      return {
        kind: 'terminal',
        taskId,
        reason: 'denied',
        code: 'open-denied',
        financial: NOT_SENT,
        previewAttempted: false,
      };
    }
    return {
      kind: 'observation-only',
      taskId,
      reason: 'observation-unavailable',
    };
  }
  if (opened.kind !== 'opened') {
    const status =
      ports.inspectTask === undefined
        ? undefined
        : await settled(() => ports.inspectTask!(), undefined);
    return {
      kind: 'observation-only',
      taskId,
      reason: opened.kind,
      ...('operationId' in opened && opened.operationId !== undefined
        ? { operationId: opened.operationId }
        : {}),
      ...(status === undefined ? {} : { status }),
    };
  }
  const operationId = opened.operationId;
  if (operationId === undefined || operationId === '') {
    await settled(() => ports.closeTask('failed'), 'unknown' as const);
    return {
      kind: 'terminal',
      taskId,
      reason: 'failed',
      code: 'operation-id-missing',
      financial: NOT_SENT,
      previewAttempted: false,
    };
  }
  let closing = false;
  let counter = 0;
  const inFlight = new Set<Promise<unknown>>();
  return {
    kind: 'owner',
    operationId,
    step: async (request) => {
      if (closing) {
        return { kind: 'refused', code: 'owner-closed' };
      }
      counter += 1;
      const running = stepOperation(
        operationId,
        executor,
        {
          ...request,
          logicalAttemptId:
            request.logicalAttemptId ?? `${operationId}#${counter}`,
        },
        ports,
        signal,
      );
      inFlight.add(running);
      const forget = () => void inFlight.delete(running);
      running.then(forget, forget);
      return running;
    },
    close: async () => {
      if (closing) {
        return 'refused';
      }
      closing = true;
      // Never close the task while an authorized send is still unsettled in this process.
      await Promise.allSettled([...inFlight]);
      let closed = await settled(
        () => ports.closeTask('closed'),
        'unknown' as const,
      );
      if (closed === 'unknown') {
        closed = await settled(
          () => ports.closeTask('closed'),
          'unknown' as const,
        );
      }
      return closed;
    },
  };
}
