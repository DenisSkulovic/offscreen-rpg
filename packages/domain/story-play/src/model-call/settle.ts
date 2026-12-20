import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { StepOutcome } from '@offscreen/models/execution';
import { lockStoryRoot } from '@offscreen/stories';
import {
  attemptClearance,
  financeTransaction,
  settleAttempt,
  type FinanceLock,
  type Outcome,
} from '@offscreen/usage/composition';
import { readTexts } from '../content/read.js';
import { prepareText, putText } from '../content/write.js';
import { storyModelCall } from '../db/tables/records.js';
import { storyText } from '../db/tables/text.js';
import { recordNotInvoked } from '../workspace/tool-calls.js';
import { digestOf } from '../workspace/tool-runtime.js';
import { committed, setState } from './store.js';
import type { Call, ModelCallResult } from './types.js';

/** What the supplier's evidence reports to Usage; it never invents a charge (SP-172). */
function outcomesOf(outcome: StepOutcome): Outcome[] {
  const { evidence } = outcome;
  const ids = evidence?.effectIds ?? [];
  const [only] = ids;
  if (evidence?.qualified === true && ids.length === 1 && only !== undefined) {
    return [
      {
        kind: 'charged',
        costUsd: evidence.amount,
        effectId: only,
        measurements: {
          input_tokens: evidence.tokens.input,
          output_tokens: evidence.tokens.output,
        },
      },
    ];
  }
  return ids.length === 0
    ? [{ kind: 'unknown' }]
    : ids.map((effectId) => ({ kind: 'unknown', effectId }));
}

/** Reports every outcome the evidence supports to Usage; false when Usage refuses one. */
async function report(
  tx: Tx,
  fin: FinanceLock,
  attemptId: string,
  outcome: StepOutcome,
) {
  for (const reported of outcomesOf(outcome)) {
    const settled = await settleAttempt(tx, fin, {
      attemptId,
      outcome: reported,
    });
    if ('reason' in settled) {
      return false;
    }
  }
  return true;
}

/** Whether the output of a sent call may continue the turn at all (SP-66, SP-69). */
const acceptable = (outcome: StepOutcome, cancelled: boolean) =>
  (outcome.result.kind === 'answer' || outcome.result.kind === 'proposals') &&
  outcome.cleanup === 'confirmed' &&
  outcome.evidence?.qualified === true &&
  !cancelled;

/** A settled call whose result is not used ends the step as failed; a cancelled one records its proposals as never invoked. */
async function unusedResult(
  { deps, input }: Call,
  outcome: StepOutcome,
  cancelled: boolean,
): Promise<ModelCallResult> {
  if (cancelled && outcome.result.kind === 'proposals') {
    // SP-69: the delivered result is not used, so its tool calls are recorded as never invoked.
    await recordNotInvoked(
      deps.db,
      { storyId: input.storyId, attemptId: input.attemptId },
      outcome.result.calls.map((call) => ({
        effectKey: `step-${String(input.ordinal)}:${call.toolCallId}`,
        tool: call.toolName,
        inputDigest: digestOf(call.toolName, call.input),
      })),
    );
  }
  return { kind: 'failed', reason: cancelled ? 'cancelled' : 'model_failure' };
}

/** B: settle the sent call, and accept its result only when Usage reports that exact attempt clear. */
export async function settle(
  call: Call,
  usageAttemptId: string,
  outcome: StepOutcome,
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
      await lockStoryRoot(tx, input.storyId);
      if (!(await report(tx, fin, usageAttemptId, outcome))) {
        return 'unresolved' as const;
      }
      const clearance = await attemptClearance(tx, fin, {
        operationId: input.operationId,
        attemptKey: row.reservationKey,
        binding: input.executorRef,
      });
      if (clearance.status !== 'clear') {
        await setState(tx, row, 'authorized', { state: 'held', evidence });
        return 'unresolved' as const;
      }
      if (prepared === undefined) {
        await setState(tx, row, 'authorized', { state: 'settled', evidence });
        return 'settled' as const;
      }
      const resultTextId = await putText(tx, input.storyId, prepared);
      const stored = await setState(tx, row, 'authorized', {
        state: 'accepted',
        resultTextId,
        resultDigest: prepared.digest,
        evidence,
      });
      return stored ? prepared.digest : ('changed' as const);
    }),
    'the settlement',
  );
  if (done === 'unresolved') {
    return { kind: 'held' };
  }
  if (done === 'changed') {
    return 'changed';
  }
  if (done === 'settled') {
    return unusedResult(call, outcome, cancelled);
  }
  return { kind: 'accepted', callId: row.id, digest: done, resultText };
}

/** The committed result of the call, only when Usage still reports that exact attempt clear and the text is not erased (SP-66). */
export async function resolveAccepted(call: Call): Promise<ModelCallResult> {
  const { deps, input, row } = call;
  const { resultTextId, resultDigest } = row;
  if (resultTextId === null || resultDigest === null) {
    return { kind: 'held' };
  }
  const found = (await readTexts(deps.db, input.storyId, [resultTextId])).get(
    resultTextId,
  );
  if (found?.state !== 'present') {
    return { kind: 'held' };
  }
  const clear = committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      const clearance = await attemptClearance(tx, fin, {
        operationId: input.operationId,
        attemptKey: row.reservationKey,
        binding: input.executorRef,
      });
      const [still] = await tx
        .select({ id: storyModelCall.id })
        .from(storyModelCall)
        .innerJoin(storyText, eq(storyText.id, storyModelCall.resultTextId))
        .where(
          and(
            eq(storyModelCall.id, row.id),
            eq(storyModelCall.state, 'accepted'),
            eq(storyModelCall.resultTextId, resultTextId),
            isNull(storyText.erasedAt),
          ),
        );
      return clearance.status === 'clear' && still !== undefined;
    }),
    'the delivery check',
  );
  return clear
    ? {
        kind: 'accepted',
        callId: row.id,
        digest: resultDigest,
        resultText: found.text,
      }
    : { kind: 'held' };
}
