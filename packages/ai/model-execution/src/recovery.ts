import { and, eq } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import {
  attemptClearance,
  financeTransaction,
} from '@offscreen/usage/composition';
import { modelCall } from './db/tables.js';
import { committed } from './store.js';
import { traceResolved } from './telemetry.js';
import { ScopeMismatch, type CallScope } from './types.js';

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

/**
 * MEX-18: resolves each open call of the operation from Usage's record of its exact physical
 * attempt (settled when clear, released when released). Nothing is sent. Returns whether every
 * open call is now known.
 */
export async function resolveOpenCalls(
  db: Db,
  input: {
    readonly operationId: string;
    readonly execution: string;
    readonly scope: CallScope;
    /** The consumer's identifiers for the spans of resolved calls (MEX-54). */
    readonly traceAttributes?: Readonly<Record<string, string>>;
  },
): Promise<boolean> {
  const calls = await db
    .select()
    .from(modelCall)
    .where(eq(modelCall.operationId, input.operationId));
  if (calls.some((call) => call.scopeId !== input.scope.id)) {
    throw new ScopeMismatch(input.operationId);
  }
  let known = true;
  for (const call of calls) {
    if (!OPEN_STATES.has(call.state)) {
      continue;
    }
    const resolved = committed(
      await financeTransaction(db, async (tx, fin) => {
        await input.scope.lock(tx);
        const found = await attemptClearance(tx, fin, {
          operationId: input.operationId,
          attemptKey: call.reservationKey,
          binding: input.execution,
        });
        if (found.status === 'absent' || !('state' in found)) {
          return undefined;
        }
        const next = resolvedState(found);
        if (next === undefined) {
          return undefined;
        }
        await tx
          .update(modelCall)
          .set({ state: next })
          .where(
            and(eq(modelCall.id, call.id), eq(modelCall.state, call.state)),
          );
        return { next, settlement: found.settlement };
      }),
      'the recovery',
    );
    if (resolved !== undefined) {
      traceResolved({
        attributes: input.traceAttributes,
        ordinal: call.ordinal,
        state: resolved.next,
        settlement: resolved.settlement,
      });
    }
    known = resolved !== undefined && known;
  }
  return known;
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
