import { readResult } from './classify.rules.js';
import type {
  AccountRefusal,
  Cause,
  NativeCost,
  NativeResult,
  NativeTokens,
  ReadResult,
  Sent,
  StepObservation,
} from './step-result.types.js';
import type { StepEvidence, StepOutcome, StepRequest } from './step.types.js';

export interface SentStep {
  readonly sent: Sent | 'hung';
  readonly effectIds: readonly string[];
  readonly cause: Cause | undefined;
}

/** Why a step is refused before the permit is asked, if it is (MOD-57, MOD-110). */
export function findRefusalBeforeSend(
  aborted: boolean,
  deadlineAt: number,
  now: number,
): StepObservation | undefined {
  if (aborted) {
    return { kind: 'cancelled', code: 'caller_abort' };
  }
  return deadlineAt > now
    ? undefined
    : { kind: 'refused', code: 'deadline_exhausted' };
}

/** Why a step proven unsent has no result (MOD-110, MOD-111, MOD-114). */
export function describeUnsent(
  cause: Cause | undefined,
  asked: boolean,
): StepObservation {
  switch (cause) {
    case 'caller_abort':
      return { kind: 'cancelled', code: cause };
    case 'deadline_exhausted':
      return { kind: 'refused', code: cause };
    case undefined:
      return { kind: 'refused', code: asked ? 'permit_refused' : 'not_sent' };
  }
}

export function toUnsentOutcome(result: StepObservation): StepOutcome {
  return { result, possiblySent: false, cleanup: 'confirmed' };
}

export function toSentOutcome(
  request: Pick<StepRequest, 'tools' | 'output'>,
  { sent, effectIds, cause }: SentStep,
): StepOutcome {
  const read = readResult(
    {
      finalOnly: request.tools === undefined,
      terminal: request.output === undefined ? 'text' : 'object',
    },
    sent,
  );
  const native = sent !== 'hung' && !sent.threw ? sent.native : undefined;
  const tokens = native?.tokens ?? {};
  return {
    result: withUsage(toStepObservation(read, cause), tokens),
    possiblySent: true,
    evidence: {
      effectIds,
      usage: tokens,
      ...toStatedFacts(read.cost, native),
    },
    cleanup: read.cleanup,
  };
}

/** An accepted observation with the step's reported token counts; a count not reported is not carried (MOD-37). */
export function withUsage(
  observation: StepObservation,
  tokens: NativeTokens,
): StepObservation {
  const { input, output } = tokens;
  if (
    (observation.kind !== 'answer' && observation.kind !== 'proposals') ||
    (input === undefined && output === undefined)
  ) {
    return observation;
  }
  return {
    ...observation,
    usage: {
      ...(input !== undefined && { inputTokens: input }),
      ...(output !== undefined && { outputTokens: output }),
    },
  };
}

/** What cannot be told decides first, then what stopped the step, then the reply (MOD-16, MOD-56, MOD-115). */
function toStepObservation(
  read: ReadResult,
  cause: Cause | undefined,
): StepObservation {
  const { verdict } = read;
  if (verdict.kind === 'unknown') {
    return { kind: 'unknown', code: verdict.code };
  }
  const refusal = findRefusedAccount(read, cause);
  if (refusal !== undefined) {
    return { kind: 'refused', code: 'account_refused', reason: refusal };
  }
  const untold = findUntold(read, cause);
  if (untold !== undefined) {
    return { kind: 'unknown', code: untold };
  }
  if (cause !== undefined) {
    return cause === 'caller_abort'
      ? { kind: 'cancelled', code: cause }
      : { kind: 'failed', code: cause };
  }
  switch (verdict.kind) {
    case 'accepted':
      return verdict.observation;
    case 'error':
      return { kind: 'failed', code: verdict.code };
    case 'rejected':
      return verdict.outcome === 'refused'
        ? { kind: 'refused', code: verdict.code }
        : { kind: 'failed', code: verdict.code };
  }
}

/** A refused account is told although it states no token count, in a step that nothing stopped (MOD-188). */
function findRefusedAccount(
  { verdict, cleanup }: ReadResult,
  cause: Cause | undefined,
): AccountRefusal | undefined {
  const told = cause === undefined && cleanup === 'confirmed';
  return told && verdict.kind === 'error' ? verdict.accountRefusal : undefined;
}

/** What of a readable reply cannot be told, if anything (MOD-18, MOD-116). */
function findUntold(
  { verdict, quantity, cleanup }: ReadResult,
  cause: Cause | undefined,
): 'quantity_invalid' | 'cleanup_unconfirmed' | undefined {
  // A complete, accepted reply stands without its token count (MOD-59).
  const complete = verdict.kind === 'accepted' && cause === undefined;
  if (quantity.state !== 'known' && !complete) {
    return 'quantity_invalid';
  }
  return cleanup === 'unconfirmed' ? 'cleanup_unconfirmed' : undefined;
}

/** The cost, status and finish reason, each only where the reply stated it (MOD-21, MOD-121 to MOD-123). */
function toStatedFacts(
  cost: NativeCost,
  native: NativeResult | undefined,
): Pick<StepEvidence, 'cost' | 'status' | 'finishReason'> {
  return {
    ...(cost.state === 'known' && { cost: cost.value }),
    ...(native?.kind === 'error' &&
      native.status !== undefined && { status: native.status }),
    ...(native?.finishReason !== undefined && {
      finishReason: native.finishReason,
    }),
  };
}
