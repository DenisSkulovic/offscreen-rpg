import type { Tx } from '@offscreen/db';
import type { ChargeEvidence } from '@offscreen/images';
import { type StepOutcome } from '@offscreen/models/execution';
import {
  usageOf,
  type FinanceLock,
  type Outcome,
  type UsageOperations,
} from '@offscreen/usage/composition';
import {
  prepareText,
  putTexts,
  scopeErased,
} from '@offscreen/text-versioning/store';
import { usdOf } from './charge.js';
import { committed, financeWhenFree, setState } from './store.js';
import { noteUnresolved } from './telemetry.js';
import type { Call, ModelCallDeps, ModelCallResult } from './types.js';

/** MEX-18: an attempt whose send never reported is settled at what was reserved, as an estimate. */
export function settleAtReservation(
  usage: UsageOperations,
  tx: Tx,
  fin: FinanceLock,
  attempt: { readonly attemptId: string; readonly amountMicrousd: bigint },
) {
  return usage.settleAttempt(tx, fin, {
    attemptId: attempt.attemptId,
    outcome: {
      kind: 'charged',
      costUsd: usdOf(attempt.amountMicrousd),
      basis: 'estimated',
      effectId: null,
    },
  });
}

/**
 * The early report of the provider's effect id (MEX-12): each new id is reported to Usage as an
 * `unknown` outcome in a finance transaction of its own, started without delaying the stream. A
 * failure is logged without content and dropped; settlement waits for every report with `settled`.
 */
export function earlyReports(
  deps: Pick<ModelCallDeps, 'db' | 'usage'>,
  attemptId: string,
) {
  const usage = usageOf(deps);
  const seen = new Set<string>();
  const pending: Promise<void>[] = [];
  const dropped = () => {
    console.error('model call: the early provider id was not reported');
  };
  return {
    onEffectId: (effectId: string): void => {
      if (seen.has(effectId)) {
        return;
      }
      seen.add(effectId);
      pending.push(
        usage
          .financeTransaction(deps.db, (tx, fin) =>
            usage.settleAttempt(tx, fin, {
              attemptId,
              outcome: { kind: 'unknown', effectId },
            }),
          )
          .then((result) => {
            if (result.status !== 'committed' || 'reason' in result.value) {
              dropped();
            }
          }, dropped),
      );
    },
    settled: async (): Promise<void> => {
      await Promise.allSettled(pending);
    },
  };
}

/** Whether the output of a sent call may continue the step at all (MEX-15). */
const acceptable = (outcome: StepOutcome, cancelled: boolean) =>
  (outcome.result.kind === 'answer' || outcome.result.kind === 'proposals') &&
  outcome.cleanup === 'confirmed' &&
  !cancelled;

/** A settled call whose result is not used ends the step as failed; a cancelled one hands its proposals back. */
function unusedResult(
  outcome: StepOutcome,
  cancelled: boolean,
  cutOff: boolean,
): ModelCallResult {
  if (cancelled && outcome.result.kind === 'proposals') {
    return {
      kind: 'failed',
      reason: 'cancelled',
      unusedCalls: outcome.result.calls.map(
        ({ toolCallId, toolName, input }) => ({ toolCallId, toolName, input }),
      ),
    };
  }
  if (cancelled) {
    return { kind: 'failed', reason: 'cancelled' };
  }
  const late =
    cutOff ||
    ('code' in outcome.result && outcome.result.code === 'deadline-exhausted');
  return { kind: 'failed', reason: late ? 'deadline' : 'model_failure' };
}

/** Why Usage did not clear the attempt (MEX-53). */
function heldFor(usage: string): ModelCallResult {
  noteUnresolved(usage);
  return { kind: 'held' };
}

/** What the settlement transaction decided, as the call's result. */
function resultAfter(
  done: string,
  sent: {
    readonly outcome: StepOutcome;
    readonly cancelled: boolean;
    readonly cutOff: boolean;
    readonly callId: string;
    readonly resultText: string;
  },
): ModelCallResult | 'changed' {
  const { outcome, cancelled, callId, resultText } = sent;
  if (
    done === 'usage-refused' ||
    done === 'usage-flagged' ||
    done === 'usage-pending'
  ) {
    return heldFor(done);
  }
  if (done === 'changed') {
    return 'changed';
  }
  if (done === 'settled' || done === 'stopped') {
    return unusedResult(outcome, cancelled || done === 'stopped', sent.cutOff);
  }
  return { kind: 'accepted', callId, digest: done, resultText };
}

/** MEX-16: holds the call unless Usage reports its exact attempt clear, and says why; else what Usage holds. */
async function holdUnlessClear(
  tx: Tx,
  fin: FinanceLock,
  { deps, input, row }: Call,
  evidence: object,
) {
  const clearance = await usageOf(deps).attemptClearance(tx, fin, {
    operationId: input.operationId,
    attemptKey: row.reservationKey,
    binding: input.execution,
  });
  if (clearance.status === 'clear') {
    return { costMicrousd: clearance.settlement?.costMicrousd };
  }
  await setState(tx, row, 'authorized', { state: 'held', evidence });
  return clearance.status === 'flagged'
    ? ('usage-flagged' as const)
    : ('usage-pending' as const);
}

/** What Usage holds for a call another run settled first; its cost may not be at hand (MEX-53). */
export interface SettledElsewhere {
  readonly costMicrousd: bigint | undefined;
}

/**
 * MEX-15, MEX-16: the row's final state, with the result when it is kept. `moved` is false when
 * another run closed the row first; a kept result then has to be read back (`changed`).
 */
async function closeRow(
  tx: Tx,
  { input, row }: Call,
  closing: {
    readonly evidence: object;
    readonly stopped: boolean;
    readonly prepared: Awaited<ReturnType<typeof prepareText>> | undefined;
  },
) {
  const { evidence, stopped, prepared } = closing;
  if (prepared === undefined || stopped) {
    const state = 'settled' as const;
    const moved = await setState(tx, row, 'authorized', { state, evidence });
    return { done: stopped ? 'stopped' : state, moved };
  }
  const [resultTextId] = (await putTexts(tx, input.scope.id, [prepared])).ids;
  if (resultTextId === undefined) {
    throw new Error('the text store returned no id');
  }
  const moved = await setState(tx, row, 'authorized', {
    state: 'accepted',
    resultTextId,
    resultDigest: prepared.digest,
    evidence,
  });
  return { done: moved ? prepared.digest : 'changed', moved };
}

/** B: settle the sent call, and accept its result only when Usage reports that exact attempt clear (MEX-16). */
export async function settle(
  call: Call,
  usageAttemptId: string,
  sent: {
    readonly outcome: StepOutcome;
    readonly charge: Outcome;
    readonly cancelled: boolean;
  },
): Promise<{
  readonly result: ModelCallResult | 'changed';
  readonly elsewhere: SettledElsewhere | undefined;
}> {
  const { outcome, charge, cancelled } = sent;
  const { deps, input, row } = call;
  const resultText = JSON.stringify(outcome.result);
  const prepared = acceptable(outcome, cancelled)
    ? await prepareText(resultText)
    : undefined;
  const evidence = { ...outcome.evidence, cleanup: outcome.cleanup };
  const { done, elsewhere } = committed(
    await financeWhenFree(deps, async (tx, fin) => {
      await input.scope.lock(tx);
      // Read under the lock: an erasure and the consumer's cancellation commit under it too (MEX-15).
      const stopped =
        (await scopeErased(tx, input.scope.id)) || !(await input.admit(tx));
      const reported = await usageOf(deps).settleAttempt(tx, fin, {
        attemptId: usageAttemptId,
        outcome: charge,
      });
      if ('reason' in reported) {
        return { done: 'usage-refused', elsewhere: undefined };
      }
      const held = await holdUnlessClear(tx, fin, call, evidence);
      if (typeof held === 'string') {
        return { done: held, elsewhere: undefined };
      }
      const closed = await closeRow(tx, call, { evidence, stopped, prepared });
      return { done: closed.done, elsewhere: closed.moved ? undefined : held };
    }),
    'the settlement',
  );
  const result = resultAfter(done, {
    outcome,
    cancelled,
    cutOff: deps.clock().getTime() >= Date.parse(row.deadline),
    callId: row.id,
    resultText,
  });
  return { result, elsewhere };
}

const ZERO = /^0*(?:\.0*)?$/u;

/** What an image job knows of its cost when it reports to Usage (MEX-36, MEX-40). */
export type ImageJobEvidence =
  | { readonly kind: 'unknown'; readonly requestId: string | null }
  | {
      readonly kind: 'charge';
      readonly charge: ChargeEvidence;
      /** A failed job whose exact cost is zero is not charged. */
      readonly failed: boolean;
    };

/** MEX-40: the Usage outcome the evidence supports; it never invents a charge. */
function imageJobOutcome(evidence: ImageJobEvidence): Outcome {
  if (evidence.kind === 'unknown') {
    return evidence.requestId === null
      ? { kind: 'unknown' }
      : { kind: 'unknown', effectId: evidence.requestId };
  }
  const { charge } = evidence;
  if (charge.state === 'unresolved') {
    return { kind: 'unknown', effectId: charge.effectId };
  }
  return evidence.failed && ZERO.test(charge.costUsd)
    ? { kind: 'not_charged', effectId: charge.effectId }
    : { kind: 'charged', costUsd: charge.costUsd, effectId: charge.effectId };
}

/** Reports an image job's evidence to Usage as the attempt's outcome (MEX-40). */
export function settleImageJob(
  usage: UsageOperations,
  tx: Tx,
  fin: FinanceLock,
  {
    attemptId,
    evidence,
  }: { readonly attemptId: string; readonly evidence: ImageJobEvidence },
) {
  return usage.settleAttempt(tx, fin, {
    attemptId,
    outcome: imageJobOutcome(evidence),
  });
}
