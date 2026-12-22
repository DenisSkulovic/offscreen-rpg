import { and, eq } from 'drizzle-orm';
import type { Db, Executor, Tx } from '@offscreen/db';
import { usageOf, type FinanceLock } from '@offscreen/usage/composition';
import { modelCall } from './db/tables.js';
import { settleAtReservation } from './settle.js';
import { committed } from './store.js';
import { traceResolved } from './telemetry.js';
import {
  ScopeMismatch,
  type CallScope,
  type ModelCallInput,
  type Row,
  type UsageSource,
} from './types.js';

type RecoveryInput = Pick<
  ModelCallInput,
  'operationId' | 'execution' | 'scope'
> &
  UsageSource;

/**
 * MEX-18: closes one open call from Usage's record of its exact physical attempt, under the scope
 * lock. An attempt still authorized is settled at its reservation, as an estimate. Nothing is sent.
 */
async function settleOpenCallIn(
  tx: Tx,
  fin: FinanceLock,
  input: RecoveryInput,
  call: Row,
) {
  await input.scope.lock(tx);
  const usage = usageOf(input);
  const read = () =>
    usage.attemptClearance(tx, fin, {
      operationId: input.operationId,
      attemptKey: call.reservationKey,
      binding: input.execution,
    });
  let found = await read();
  if ('state' in found && found.state === 'authorized') {
    await settleAtReservation(usage, tx, fin, found);
    found = await read();
  }
  if (
    !('state' in found) ||
    (found.state !== 'settled' && found.state !== 'released')
  ) {
    throw new Error(`the open call ${call.id} was not settled`);
  }
  await tx
    .update(modelCall)
    .set({ state: found.state })
    .where(and(eq(modelCall.id, call.id), eq(modelCall.state, 'authorized')));
  return { state: found.state, settlement: found.settlement };
}

/** `settleOpenCallIn` in a finance transaction of its own. */
export async function settleOpenCall(db: Db, input: RecoveryInput, call: Row) {
  return committed(
    await usageOf(input).financeTransaction(db, (tx, fin) =>
      settleOpenCallIn(tx, fin, input, call),
    ),
    'the recovery',
  );
}

interface OpenCallsInput extends UsageSource {
  readonly operationId: string;
  readonly execution: string;
  readonly scope: CallScope;
  /** The consumer's identifiers for the spans of resolved calls (MEX-54). */
  readonly traceAttributes?: Readonly<Record<string, string>>;
}

/** The calls of the operation that are still open; all its calls must be of the scope. */
async function openCallsOf(db: Executor, input: OpenCallsInput) {
  const calls = await db
    .select()
    .from(modelCall)
    .where(eq(modelCall.operationId, input.operationId));
  if (calls.some((call) => call.scopeId !== input.scope.id)) {
    throw new ScopeMismatch(input.operationId);
  }
  return calls.filter((call) => call.state === 'authorized');
}

/** MEX-18: closes each open call of the operation. */
export async function settleOpenCalls(
  db: Db,
  input: OpenCallsInput,
): Promise<void> {
  for (const call of await openCallsOf(db, input)) {
    traceResolved({
      attributes: input.traceAttributes,
      ordinal: call.ordinal,
      ...(await settleOpenCall(db, input, call)),
    });
  }
}

/** MEX-18: closes each open call inside the consumer's finance transaction, without a span. */
export async function settleOpenCallsIn(
  tx: Tx,
  fin: FinanceLock,
  input: Omit<OpenCallsInput, 'traceAttributes'>,
): Promise<void> {
  for (const call of await openCallsOf(tx, input)) {
    await settleOpenCallIn(tx, fin, input, call);
  }
}

/** MEX-19: whether every call of the operation holds its accepted result. */
export async function everyCallAccepted(
  db: Db,
  operationId: string,
): Promise<boolean> {
  const calls = await db
    .select({ state: modelCall.state })
    .from(modelCall)
    .where(eq(modelCall.operationId, operationId));
  return calls.every((call) => call.state === 'accepted');
}
