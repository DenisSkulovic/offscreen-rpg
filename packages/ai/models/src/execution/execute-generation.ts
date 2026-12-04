// Private logical owner loop shared by complete and streamed generation (LLM-D01-01 T01).
// Provider-neutral: no SDK import, no permit, no money arithmetic. Every external fact
// (financial disposition, reservation, authorization, close) arrives through a fixture-supplied
// port. The module is intentionally not exported from `src/index.ts` (no public entrypoint before C01).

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
  readonly sinkStallMs: number;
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
  /** Awaited bounded handoff. False means the loop stopped delivery; the attempt should end. */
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
  canDisclose?(): boolean | Promise<boolean>;
  onPreview?(chunk: PreviewChunk<P>): void | Promise<void>;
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
    policy.sinkStallMs,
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
  if (!valid) throw new RangeError('invalid generation policy');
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
  const sinks: { settled: boolean; done: Promise<void> }[] = [];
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

  const emit = async (
    attempt: AttemptRef,
    mode: 'append' | 'replace',
    value: P,
  ): Promise<boolean> => {
    if (
      stop !== undefined ||
      cleanupUnconfirmed ||
      ports.onPreview === undefined
    )
      return false;
    if (value === '') return true;
    if (remaining() <= 0) {
      setStop('deadline', 'deadline-exhausted');
      return false;
    }
    const size = previewSize(value);
    if (
      previewCount + 1 > policy.maxPreviewCount ||
      previewBytes + size > policy.maxPreviewBytes
    ) {
      setStop('limit', 'preview-cap');
      return false;
    }
    if (ports.canDisclose !== undefined && !(await ports.canDisclose())) {
      setStop('denied', 'disclosure-denied');
      return false;
    }
    if (stop !== undefined) return false;
    // Sticky before the sink is invoked; a throwing or stalled sink never clears it.
    previewAttempted = true;
    previewCount += 1;
    previewBytes += size;
    const record = { settled: false, done: Promise.resolve() };
    sinks.push(record);
    const chunk: PreviewChunk<P> = {
      taskId,
      logicalAttemptId: attempt.logicalAttemptId,
      mode,
      value,
    };
    const handoff = (async () => ports.onPreview!(chunk))();
    record.done = handoff.then(
      () => {
        record.settled = true;
      },
      () => {
        record.settled = true;
      },
    );
    const stall = new AbortController();
    const verdict = await Promise.race([
      handoff.then(
        () => 'ok' as const,
        () => 'threw' as const,
      ),
      clock
        .sleep(policy.sinkStallMs, stall.signal)
        .then((fired) => (fired ? ('stall' as const) : NEVER)),
    ]);
    stall.abort();
    if (verdict === 'ok') return stop === undefined;
    setStop('failed', verdict === 'stall' ? 'sink-stalled' : 'sink-failed');
    return false;
  };

  const gate = (): { reason: TerminalReason; code: string } | undefined => {
    if (stop !== undefined) return { reason: stop.reason, code: stop.code };
    if (cleanupUnconfirmed)
      return { reason: 'cleanup-unconfirmed', code: 'cleanup-unconfirmed' };
    if (remaining() - policy.marginMs <= 0)
      return { reason: 'deadline', code: 'deadline-exhausted' };
    if (counters.logical >= policy.maxLogicalAttempts)
      return { reason: 'limit', code: 'logical-cap' };
    if (counters.physical >= policy.maxPhysicalOrdinals)
      return { reason: 'limit', code: 'physical-cap' };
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
      if (remaining() - policy.marginMs <= 0)
        setStop('deadline', 'deadline-exhausted');
      else setStop('failed', 'attempt-timeout');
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
    // A sink handoff that already started must settle too; it is never discarded.
    const pendingSink = sinks.some((record) => !record.settled);
    if (pendingSink) {
      const wait = new AbortController();
      const done = await Promise.race([
        Promise.all(sinks.map((record) => record.done)).then(
          () => 'done' as const,
        ),
        clock
          .sleep(policy.cleanupMs, wait.signal)
          .then((fired) => (fired ? ('cap' as const) : NEVER)),
      ]);
      wait.abort();
      if (done === 'cap') cleanupUnconfirmed = true;
    }
    if (result.cleanup === 'unconfirmed') cleanupUnconfirmed = true;
    return result;
  };

  const loop = async (): Promise<Draft<T>> => {
    let correction: string | undefined;
    for (;;) {
      const blocked = gate();
      if (blocked !== undefined) return terminal(blocked.reason, blocked.code);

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
      if (reserved === 'denied')
        return terminal('denied', 'reservation-denied');
      if (reserved === 'unknown') {
        return terminal('unresolved-effect', 'reserve-unknown', {
          kind: 'unresolved',
          reason: 'reserve-unknown',
        });
      }
      // Reservation is committed but nothing is sent yet; recheck stop and time before authorizing.
      if (remaining() - policy.marginMs <= 0)
        setStop('deadline', 'deadline-exhausted');
      const openReservation: FinancialDisposition = {
        kind: 'unresolved',
        reason: 'reservation-open',
      };
      const afterReserve = stopped(openReservation);
      if (afterReserve !== undefined) return afterReserve;

      const authorized = await settled(
        () => ports.authorizeDispatch(attempt),
        'unknown' as const,
      );
      if (authorized === 'denied')
        return terminal('denied', 'authorization-denied', openReservation);
      if (authorized === 'unknown') {
        return terminal('unresolved-effect', 'authorization-unknown', {
          kind: 'unresolved',
          reason: 'authorization-unknown',
        });
      }
      if (remaining() - policy.marginMs <= 0)
        setStop('deadline', 'deadline-exhausted');
      const afterAuthorize = stopped(openReservation);
      if (afterAuthorize !== undefined) return afterAuthorize;

      const result = await runAttempt(attempt, correction);
      correction = undefined;
      const quantityValid = observedQuantity(result.quantity);
      const priorStop = stop;
      if (quantityValid) {
        counters.quantity += result.quantity;
        if (counters.quantity > policy.quantityCeiling)
          setStop('limit', 'quantity-overrun');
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
      if (financial.kind === 'unresolved')
        return terminal('unresolved-effect', financial.reason, financial);
      if (financial.kind === 'settled-held')
        return terminal('settled-held', financial.reason, financial);
      if (!quantityValid) {
        const unresolved: FinancialDisposition = {
          kind: 'unresolved',
          reason: 'possibly-dispatched',
        };
        // An earlier stop or unconfirmed cleanup keeps its reason; the exposure is still unresolved.
        if (priorStop !== undefined)
          return terminal(priorStop.reason, priorStop.code, unresolved);
        if (cleanupUnconfirmed)
          return terminal('cleanup-unconfirmed', 'cleanup-unconfirmed', unresolved);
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
      if (afterSettle !== undefined) return afterSettle;
      if (cleanupUnconfirmed)
        return terminal(
          'cleanup-unconfirmed',
          'cleanup-unconfirmed',
          financial,
        );
      if (result.kind === 'unavailable')
        return terminal('result-unavailable', 'result-unavailable', financial);

      // Regeneration is only for settled-compatible, originally eligible invalid results before any preview.
      let invalidCode: string | undefined;
      if (result.kind === 'invalid') invalidCode = result.code;
      if (result.kind === 'candidate') {
        const verdict = await settled<SemanticVerdict | 'threw'>(
          async () =>
            ports.validateSemantics?.(result.value) ?? { valid: true },
          'threw',
        );
        if (verdict === 'threw')
          return terminal('failed', 'validator-failed', financial);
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
        if (previewAttempted || gate() !== undefined)
          return terminal('rejected', invalidCode, financial);
        correction = invalidCode;
        continue;
      }
      if (result.kind === 'incomplete')
        return terminal('rejected', result.code, financial);
      if (result.kind === 'failed')
        return terminal('failed', result.code, financial);
      if (result.kind !== 'transient')
        return terminal(
          'failed',
          result.kind === 'interrupted' ? result.code : 'unclassified',
          financial,
        );

      // After authorization a not-sent transient is an unreleased exposure; never resend.
      if (financial.kind === 'not-sent')
        return terminal('unresolved-effect', 'authorization-unreleased', {
          kind: 'unresolved',
          reason: 'possibly-dispatched',
        });
      // transient: settled-compatible, no preview, bounded abortable backoff.
      if (previewAttempted)
        return terminal('failed', 'transient-after-preview', financial);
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
      if (delay + policy.marginMs >= remaining())
        return terminal('deadline', 'retry-after-exceeds-remaining', financial);
      if (!(await clock.sleep(delay, ctl.signal))) {
        const aborted = stopped(financial);
        if (aborted !== undefined) return aborted;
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
  if (closed === 'unknown')
    closed = await settled(
      () => ports.closeTask(closeReason),
      'unknown' as const,
    );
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
