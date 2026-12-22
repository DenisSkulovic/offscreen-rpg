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

/** The calls a row can be in when its execution ended: `authorized` and `held` are open. */
const OPEN_STATES: ReadonlySet<string> = new Set(['authorized', 'held']);

/** The row state Usage's record of a call's physical attempt supports, or none while it is unknown. */
function resolvedState(found: {
  readonly state: string;
  readonly status: string;
}): 'released' | 'settled' | undefined {
  if (found.state === 'released') {
    return 'released';
  }
  return found.status === 'clear' ? 'settled' : undefined;
}

type RecoveryInput = Pick<
  ModelCallInput,
  'operationId' | 'execution' | 'scope'
> &
  UsageSource;

/**
 * MEX-18: closes one open call from Usage's record of its exact physical attempt, under the scope
 * lock. An attempt still authorized is settled at once at its reservation, as an estimate. Nothing
 * is sent. Undefined while the call stays unknown.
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
  if (!('state' in found)) {
    return undefined;
  }
  const next = resolvedState(found);
  if (next === undefined) {
    return undefined;
  }
  await tx
    .update(modelCall)
    .set({ state: next })
    .where(and(eq(modelCall.id, call.id), eq(modelCall.state, call.state)));
  return { next, settlement: found.settlement };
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
  return calls.filter((call) => OPEN_STATES.has(call.state));
}

function traceOf(
  input: OpenCallsInput,
  call: Row,
  resolved: NonNullable<Awaited<ReturnType<typeof settleOpenCallIn>>>,
) {
  traceResolved({
    attributes: input.traceAttributes,
    ordinal: call.ordinal,
    state: resolved.next,
    settlement: resolved.settlement,
  });
}

/**
 * MEX-18: closes each open call of the operation. Returns whether every open call is now known.
 */
export async function settleOpenCalls(
  db: Db,
  input: OpenCallsInput,
): Promise<boolean> {
  let known = true;
  for (const call of await openCallsOf(db, input)) {
    const resolved = await settleOpenCall(db, input, call);
    if (resolved !== undefined) {
      traceOf(input, call, resolved);
    }
    known = resolved !== undefined && known;
  }
  return known;
}

/**
 * MEX-18: `settleOpenCalls` inside the consumer's finance transaction. `report` writes the spans
 * of the resolved calls and is called after the commit (MEX-54).
 */
export async function settleOpenCallsIn(
  tx: Tx,
  fin: FinanceLock,
  input: OpenCallsInput,
): Promise<{ readonly known: boolean; readonly report: () => void }> {
  const spans: (() => void)[] = [];
  let known = true;
  for (const call of await openCallsOf(tx, input)) {
    const resolved = await settleOpenCallIn(tx, fin, input, call);
    if (resolved !== undefined) {
      spans.push(() => {
        traceOf(input, call, resolved);
      });
    }
    known = resolved !== undefined && known;
  }
  return {
    known,
    report: () => {
      for (const span of spans) {
        span();
      }
    },
  };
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
