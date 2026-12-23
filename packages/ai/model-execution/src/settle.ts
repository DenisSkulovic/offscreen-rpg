import type { Tx } from '@offscreen/db';
import type { ChargeEvidence } from '@offscreen/images';
import { type StepOutcome } from '@offscreen/models/execution';
import {
  createUsageServices,
  type FinanceLock,
  type Outcome,
  type UsageServices,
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

/** Settles an attempt; what Usage warns of is logged and holds nothing (MEX-13). */
async function settleWarned(
  usage: UsageServices,
  tx: Tx,
  fin: FinanceLock,
  settlement: { readonly attemptId: string; readonly outcome: Outcome },
) {
  const settled = await usage.settlement.settleAttempt(tx, fin, settlement);
  if (settled.status === 'settled' && settled.warnings.length > 0) {
    const { attemptId, outcome } = settlement;
    console.warn(
      `usage attempt ${attemptId}: ${settled.warnings.join(', ')} (USD ${outcome.costUsd}, effect ${outcome.effectId ?? 'none'})`,
    );
  }
  return settled;
}

/** What a possibly sent call or job costs when nothing states it: what was reserved, as an estimate (MEX-18, MEX-40). */
export function settleAtReservation(
  usage: UsageServices,
  tx: Tx,
  fin: FinanceLock,
  attempt: { readonly attemptId: string; readonly amountMicrousd: bigint },
) {
  return settleWarned(usage, tx, fin, {
    attemptId: attempt.attemptId,
    outcome: {
      costUsd: usdOf(attempt.amountMicrousd),
      basis: 'estimated',
      effectId: null,
    },
  });
}

/**
 * The early record of the provider's effect id (MEX-12): each new id is recorded with Usage in a
 * finance transaction of its own, started without delaying the stream. A failure is logged without
 * content and dropped; settlement waits for every record with `settled`.
 */
export function earlyRecords(
  deps: Pick<ModelCallDeps, 'db' | 'usage'>,
  attemptId: string,
) {
  const usage = deps.usage ?? createUsageServices();
  const seen = new Set<string>();
  const pending: Promise<void>[] = [];
  const dropped = () => {
    console.error(
      `model call: the early provider id of ${attemptId} was not recorded`,
    );
  };
  return {
    onEffectId: (effectId: string): void => {
      if (seen.has(effectId)) {
        return;
      }
      seen.add(effectId);
      pending.push(
        usage.finance
          .financeTransaction(deps.db, (tx, fin) =>
            usage.settlement.recordEffect(tx, fin, { attemptId, effectId }),
          )
          .then((result) => {
            if (
              result.status !== 'committed' ||
              result.value.status !== 'recorded'
            ) {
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
  if (done === 'usage-refused') {
    noteUnresolved(done);
    return { kind: 'held' };
  }
  if (done === 'changed') {
    return 'changed';
  }
  if (done === 'settled' || done === 'stopped') {
    return unusedResult(outcome, cancelled || done === 'stopped', sent.cutOff);
  }
  return { kind: 'accepted', callId, digest: done, resultText };
}

/**
 * MEX-15, MEX-16: the row's final state, with the result when it is kept. When another run closed
 * the row first, a kept result has to be read back (`changed`).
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
    await setState(tx, row, 'authorized', { state: 'settled', evidence });
    return stopped ? 'stopped' : 'settled';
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
  return moved ? prepared.digest : 'changed';
}

/** B: settle the sent call and accept its result with the settlement; one Usage refuses leaves the call open (MEX-16). */
export async function settle(
  call: Call,
  usageAttemptId: string,
  sent: {
    readonly outcome: StepOutcome;
    readonly charge: Outcome;
    readonly cancelled: boolean;
  },
): Promise<ModelCallResult | 'changed'> {
  const { outcome, charge, cancelled } = sent;
  const { deps, input, row } = call;
  const resultText = JSON.stringify(outcome.result);
  const prepared = acceptable(outcome, cancelled)
    ? await prepareText(resultText)
    : undefined;
  const evidence = { ...outcome.evidence, cleanup: outcome.cleanup };
  const done = committed(
    await financeWhenFree(deps, async (tx, fin) => {
      await input.scope.lock(tx);
      // Read under the lock: an erasure and the consumer's cancellation commit under it too (MEX-15).
      const stopped =
        (await scopeErased(tx, input.scope.id)) || !(await input.admit(tx));
      const settled = await settleWarned(
        deps.usage ?? createUsageServices(),
        tx,
        fin,
        {
          attemptId: usageAttemptId,
          outcome: charge,
        },
      );
      return settled.status === 'settled'
        ? closeRow(tx, call, { evidence, stopped, prepared })
        : ('usage-refused' as const);
    }),
    'the settlement',
  );
  return resultAfter(done, {
    outcome,
    cancelled,
    cutOff: deps.clock().getTime() >= Date.parse(row.deadline),
    callId: row.id,
    resultText,
  });
}

/** MEX-40: an image job costs exactly what the provider states, zero included, or its reservation, also when Usage refuses that cost. */
export async function settleImageJob(
  usage: UsageServices,
  tx: Tx,
  fin: FinanceLock,
  attempt: {
    readonly attemptId: string;
    readonly amountMicrousd: bigint;
    readonly charge: ChargeEvidence | undefined;
  },
) {
  const { attemptId, charge } = attempt;
  if (charge?.state === 'exact') {
    const { costUsd, effectId } = charge;
    const settled = await settleWarned(usage, tx, fin, {
      attemptId,
      outcome: { costUsd, basis: 'reported', effectId },
    });
    if (settled.status === 'settled') {
      return settled;
    }
    console.error(
      `usage attempt ${attemptId}: the stated cost was refused (${settled.reason}; USD ${costUsd}, effect ${effectId})`,
    );
  }
  return settleAtReservation(usage, tx, fin, attempt);
}
