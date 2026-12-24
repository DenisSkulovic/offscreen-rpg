// The outcome of one step from what happened: the precedence that makes any uncertain exposure unknown (MOD-18),
// and the facts of what may have been spent.
import { readResult } from './classify.rules.js';
import type {
  Cause,
  NativeResult,
  StepObservation,
  NativeTokens,
  Sent,
} from './step-result.types.js';
import type {
  StepEvidence,
  StepOutcome,
  StepRequest,
  StepTokens,
} from './step.types.js';

export const stepFailure = (
  kind: 'refused' | 'failed' | 'unknown' | 'cancelled',
  code: string,
): { readonly kind: typeof kind; readonly code: string } => ({ kind, code });

type Read = ReturnType<typeof readResult>;

/** MOD-18: why the reply's exposure cannot be classified, if it cannot. */
function unknownCode(
  { verdict, quantity, cleanup }: Read,
  complete: boolean,
): string | undefined {
  if (verdict.kind === 'unknown') {
    return verdict.code;
  }
  if (quantity.state !== 'known' && !complete) {
    return 'quantity-invalid';
  }
  return cleanup === 'unconfirmed' ? 'cleanup-unconfirmed' : undefined;
}

export function toStepObservation(
  read: Read,
  cause: Cause | undefined,
): StepObservation {
  const { verdict } = read;
  const complete = verdict.kind === 'accepted' && cause === undefined;
  // A complete, accepted reply stands without its token count (MOD-18).
  const unclassified = unknownCode(read, complete);
  if (unclassified !== undefined) {
    return stepFailure('unknown', unclassified);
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
  // An unknown verdict has already returned above.
  return verdict.kind === 'accepted'
    ? verdict.observation
    : stepFailure('unknown', verdict.code);
}

/** An accepted observation with the step's reported token counts (MOD-37); a count not reported is not carried. */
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
      ...(input === undefined ? {} : { inputTokens: input }),
      ...(output === undefined ? {} : { outputTokens: output }),
    },
  };
}

export const toUnsentOutcome = (result: StepObservation): StepOutcome => ({
  result,
  possiblySent: false,
  cleanup: 'confirmed',
});

/** MOD-16: why a step is refused before the permit is asked, if it is. */
export function findRefusalBeforeSend(
  aborted: boolean,
  deadlineAt: number,
  now: number,
) {
  if (aborted) {
    return stepFailure('cancelled', 'caller-abort');
  }
  return deadlineAt > now
    ? undefined
    : stepFailure('refused', 'deadline-exhausted');
}

/** MOD-17: why a step proven unsent has no result. */
export const describeUnsent = (cause: Cause | undefined, asked: boolean) =>
  cause === undefined
    ? stepFailure('refused', asked ? 'permit-refused' : 'not-sent')
    : stepFailure(cause === 'caller-abort' ? 'cancelled' : 'refused', cause);

/** What the reply stated, for the step's evidence (MOD-21). */
function toStepEvidence(
  effectIds: readonly string[],
  cost: ReturnType<typeof readResult>['cost'],
  native: NativeResult | undefined,
  usage: StepTokens,
): StepEvidence {
  return {
    effectIds,
    usage,
    ...(cost.state === 'known' && { cost: cost.value }),
    ...(native?.kind === 'error' &&
      native.status !== undefined && { status: native.status }),
    ...(native?.kind === 'ok' && { finishReason: native.finishReason }),
  };
}

export function toSentOutcome(
  request: StepRequest,
  step: {
    readonly sent: Sent | 'hung';
    readonly effectIds: readonly string[];
    readonly cause: Cause | undefined;
  },
): StepOutcome {
  const { sent, effectIds } = step;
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
    result: withUsage(toStepObservation(read, step.cause), tokens),
    possiblySent: true,
    evidence: toStepEvidence(effectIds, read.cost, native, tokens),
    cleanup: read.cleanup,
  };
}
