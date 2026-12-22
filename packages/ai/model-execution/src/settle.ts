import { sql } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import type { ChargeEvidence } from '@offscreen/images';
import {
  chargeOf,
  type StepOutcome,
  type StepTokens,
  type UnitPrices,
} from '@offscreen/models/execution';
import {
  attemptClearance,
  financeTransaction,
  settleAttempt,
  type FinanceLock,
  type Outcome,
} from '@offscreen/usage/composition';
import {
  prepareText,
  putTexts,
  readTexts,
  scopeErased,
} from '@offscreen/text-versioning/store';
import { committed, setState } from './store.js';
import { noteUnresolved } from './telemetry.js';
import type { Call, ModelCallResult } from './types.js';

/** The single provider identity of the reply, or none. */
const identityOf = (ids: readonly string[]) =>
  ids.length === 1 ? (ids[0] ?? null) : null;

const priceList = (prices: UnitPrices): Record<string, number> =>
  Object.fromEntries(
    Object.entries(prices).map(([name, price]) => [name, Number(price)]),
  );

const measured = ({ input, output }: StepTokens) =>
  input === undefined || output === undefined
    ? {}
    : { measurements: { input_tokens: input, output_tokens: output } };

/** MEX-13, MEX-14: what the sent call cost, from its reply and the reservation; never a read. */
export function chargeFor(
  prices: UnitPrices,
  reservedMicrousd: bigint,
  outcome: StepOutcome,
): Extract<Outcome, { kind: 'charged' }> {
  const { effectIds, usage, cost, status } = outcome.evidence ?? {
    effectIds: [],
    usage: {},
  };
  const conflicting = effectIds.length > 1;
  if (conflicting) {
    console.warn('model call: the reply named two provider ids');
  }
  const effectId = identityOf(effectIds);
  const { costUsd, basis } = chargeOf(
    prices,
    reservedMicrousd,
    conflicting
      ? { usage: {} }
      : {
          usage,
          ...(cost !== undefined && { cost }),
          ...(status !== undefined && { status }),
          ...(effectId !== null && { effectId }),
        },
  );
  return {
    kind: 'charged',
    costUsd,
    basis,
    effectId,
    ...measured(usage),
    priceList: priceList(prices),
  };
}

/** Micro-USD as exact decimal USD. */
const usdOf = (micro: bigint) => {
  const digits = micro.toString().padStart(7, '0');
  return `${digits.slice(0, -6)}.${digits.slice(-6)}000000`;
};

/** MEX-18: an attempt whose send never reported is settled at what was reserved, as an estimate. */
export function settleAtReservation(
  tx: Parameters<typeof settleAttempt>[0],
  fin: FinanceLock,
  attempt: { readonly attemptId: string; readonly amountMicrousd: bigint },
) {
  return settleAttempt(tx, fin, {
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
export function earlyReports(db: Db, attemptId: string) {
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
        financeTransaction(db, (tx, fin) =>
          settleAttempt(tx, fin, {
            attemptId,
            outcome: { kind: 'unknown', effectId },
          }),
        ).then((result) => {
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
  return { kind: 'failed', reason: cancelled ? 'cancelled' : 'model_failure' };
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
    return unusedResult(outcome, cancelled || done === 'stopped');
  }
  return { kind: 'accepted', callId, digest: done, resultText };
}

/** B: settle the sent call, and accept its result only when Usage reports that exact attempt clear (MEX-16). */
export async function settle(
  call: Call,
  usageAttemptId: string,
  outcome: StepOutcome,
  charge: Outcome,
  cancelled: boolean,
): Promise<ModelCallResult | 'changed'> {
  const { deps, input, row } = call;
  const resultText = JSON.stringify(outcome.result);
  const prepared = acceptable(outcome, cancelled)
    ? await prepareText(resultText)
    : undefined;
  const evidence = { ...outcome.evidence, cleanup: outcome.cleanup };
  const done = committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      await input.scope.lock(tx);
      // Read under the lock: an erasure and the consumer's cancellation commit under it too (MEX-15).
      const stopped =
        (await scopeErased(tx, input.scope.id)) || !(await input.admit(tx));
      const reported = await settleAttempt(tx, fin, {
        attemptId: usageAttemptId,
        outcome: charge,
      });
      if ('reason' in reported) {
        return 'usage-refused' as const;
      }
      const clearance = await attemptClearance(tx, fin, {
        operationId: input.operationId,
        attemptKey: row.reservationKey,
        binding: input.execution,
      });
      if (clearance.status !== 'clear') {
        await setState(tx, row, 'authorized', { state: 'held', evidence });
        return clearance.status === 'flagged'
          ? ('usage-flagged' as const)
          : ('usage-pending' as const);
      }
      if (prepared === undefined || stopped) {
        await setState(tx, row, 'authorized', { state: 'settled', evidence });
        return stopped ? ('stopped' as const) : ('settled' as const);
      }
      const [resultTextId] = (await putTexts(tx, input.scope.id, [prepared]))
        .ids;
      if (resultTextId === undefined) {
        throw new Error('the text store returned no id');
      }
      const moved = await setState(tx, row, 'authorized', {
        state: 'accepted',
        resultTextId,
        resultDigest: prepared.digest,
        evidence,
      });
      return moved ? prepared.digest : ('changed' as const);
    }),
    'the settlement',
  );
  return resultAfter(done, {
    outcome,
    cancelled,
    callId: row.id,
    resultText,
  });
}

/** The committed result of the call, only when Usage still reports that exact attempt clear and the text is not erased (MEX-17). */
export async function resolveAccepted(call: Call): Promise<ModelCallResult> {
  const { deps, input, row } = call;
  const { resultTextId, resultDigest } = row;
  if (resultTextId === null || resultDigest === null) {
    return { kind: 'held' };
  }
  const [found] = await readTexts(deps.db, input.scope.id, [resultTextId]);
  if (found?.state !== 'present' || found.text === undefined) {
    noteUnresolved('result-unavailable');
    return { kind: 'held' };
  }
  const resultText = found.text;
  const clear = committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      const clearance = await attemptClearance(tx, fin, {
        operationId: input.operationId,
        attemptKey: row.reservationKey,
        binding: input.execution,
      });
      const { rows: still } = await tx.execute(sql`
        select 1 from model_call c
        join stored_text t on t.scope_id = c.scope_id and t.id = c.result_text_id
        where c.id = ${row.id} and c.state = 'accepted'
          and c.result_text_id = ${resultTextId} and t.erased_at is null`);
      return clearance.status === 'clear' && still.length > 0;
    }),
    'the delivery check',
  );
  if (!clear) {
    noteUnresolved('result-unavailable');
    return { kind: 'held' };
  }
  return { kind: 'accepted', callId: row.id, digest: resultDigest, resultText };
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
  tx: Parameters<typeof settleAttempt>[0],
  fin: FinanceLock,
  attemptId: string,
  evidence: ImageJobEvidence,
) {
  return settleAttempt(tx, fin, {
    attemptId,
    outcome: imageJobOutcome(evidence),
  });
}
