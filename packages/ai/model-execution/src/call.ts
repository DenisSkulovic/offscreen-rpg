import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Span } from '@opentelemetry/api';
import type { PreparedWire } from '@offscreen/models/execution';
import { modelCall } from './db/tables.js';
import { settleOpenCall } from './recovery.js';
import { chargeFor } from './charge.js';
import { resolveAccepted } from './delivery.js';
import { earlyReports, settle } from './settle.js';
import { assertScope, loadRow, record } from './store.js';
import {
  noteRefusal,
  noteUnresolved,
  recordDispatch,
  recordSent,
  recordSettlement,
  recordUnsent,
  traceCall,
} from './telemetry.js';
import { authorize, release, reserve, workLimit } from './transitions.js';
import {
  attemptOf,
  keyOf,
  ScopeErased,
  ScopeMismatch,
  type Call,
  type ModelCallDeps,
  type ModelCallInput,
  type ModelCallResult,
  type Row,
} from './types.js';

/**
 * Recovery reads the call's row and Usage's record and sends nothing. A call that may
 * have been sent is never sent again; only a proven release leads to another send.
 */
async function recover(
  deps: ModelCallDeps,
  input: ModelCallInput,
): Promise<ModelCallResult> {
  const row = await loadRow(deps.db, input);
  if (row === undefined) {
    return { kind: 'held' };
  }
  if (row.state === 'accepted') {
    return resolveAccepted({ deps, input, row });
  }
  if (row.state === 'settled') {
    return { kind: 'failed', reason: 'model_failure' };
  }
  if (row.state === 'released') {
    return { kind: 'released' };
  }
  // A call that may have been sent and has no result: settled at its reservation (MEX-17).
  const open = row.state === 'authorized' || row.state === 'held';
  if (
    open &&
    (await settleOpenCall(deps.db, { ...input, usage: deps.usage }, row))
  ) {
    return { kind: 'failed', reason: 'model_failure' };
  }
  noteUnresolved('unresolved-record');
  return { kind: 'held' };
}

/** The row to run: recorded first, or reset for another try of a call proven unsent (MEX-10). */
async function rowToRun(deps: ModelCallDeps, input: ModelCallInput) {
  const row = await loadRow(deps.db, input);
  if (row === undefined) {
    return deps.clock() >= input.deadline ? undefined : record(deps, input);
  }
  if (row.scopeId !== input.scope.id) {
    // Another run bound the operation to its scope after the first check (MEX-3).
    throw new ScopeMismatch(input.operationId);
  }
  if (row.state !== 'released') {
    return row;
  }
  const [reset] = await deps.db
    .update(modelCall)
    .set({
      state: 'recorded',
      reservationKey: keyOf(row.id, attemptOf(row.reservationKey) + 1),
      usageAttemptId: null,
    })
    .where(and(eq(modelCall.id, row.id), eq(modelCall.state, 'released')))
    .returning();
  return reset ?? loadRow(deps.db, input);
}

const digestOfBytes = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');

/** Sends once under one permit that matches the exact wire, then settles (MEX-8). */
async function send(
  call: TracedCall,
  usageAttemptId: string,
  wire: PreparedWire,
): Promise<ModelCallResult> {
  const { deps, input, row } = call;
  const early = earlyReports(deps, usageAttemptId);
  let permit = true;
  const outcome = await deps.invoker.invoke(input.request, {
    deadlineAt: Date.parse(row.deadline),
    consume: (bytes) => {
      const allowed = permit && digestOfBytes(bytes) === wire.sha256;
      permit = false;
      if (allowed) {
        recordDispatch(call.span);
      }
      return allowed;
    },
    onEffectId: early.onEffectId,
  });
  await early.settled();
  if (!outcome.possiblySent) {
    recordUnsent(call.span, outcome);
    // Models proved nothing was sent, so Usage releases the authorized reservation (USG-21).
    return (await release(call, usageAttemptId, 'authorized'))
      ? { kind: 'released' }
      : { kind: 'held' };
  }
  recordSent(call.span, outcome);
  const charge = chargeFor(input.prices, input.quote(wire), outcome);
  const { result: settled, elsewhere } = await settle(call, usageAttemptId, {
    outcome,
    charge: charge.outcome,
    cancelled: input.request.abortSignal.aborted,
  });
  const result = settled === 'changed' ? await recover(deps, input) : settled;
  recordSettlement(call.span, charge, {
    stated: outcome.evidence?.cost,
    result,
    elsewhere,
  });
  return result;
}

/** A stable wire, or none: the request is serialized twice and must give identical bytes (MEX-4). */
async function stableWire(call: Call) {
  const { invoker } = call.deps;
  const wire = await invoker.prepareWire(call.input.request);
  const again = await invoker.prepareWire(call.input.request);
  return wire.sha256 === again.sha256 ? wire : undefined;
}

/** A call that reached its cutoff or was cancelled before its send is released, never sent (MEX-9). */
async function stopBeforeSend(
  call: Call,
  usageAttemptId: string,
): Promise<ModelCallResult | undefined> {
  const cancelled = call.input.request.abortSignal.aborted;
  if (
    !cancelled &&
    call.deps.clock().getTime() < Date.parse(call.row.deadline)
  ) {
    return undefined;
  }
  return (await release(call, usageAttemptId))
    ? { kind: 'failed', reason: cancelled ? 'cancelled' : 'deadline' }
    : { kind: 'held' };
}

/** What the authorization allows: the one send, or the stop it says (MEX-6, MEX-8). */
function afterAuthorization(
  call: TracedCall,
  usageAttemptId: string,
  wire: PreparedWire,
  granted: Awaited<ReturnType<typeof authorize>>,
): Promise<ModelCallResult> | ModelCallResult {
  switch (granted.kind) {
    case 'revoked':
      return { kind: 'failed', reason: 'cancelled' };
    case 'refused':
      noteRefusal(granted.reason);
      return refusal(granted.reason);
    case 'unknown':
    case 'unreleased':
      return { kind: 'held' };
    case 'authorized':
      return send(call, usageAttemptId, wire);
  }
}

const refusal = (reason: string): ModelCallResult =>
  ['attempts_exhausted', 'envelope_exceeded', 'frozen'].includes(reason)
    ? workLimit(reason)
    : { kind: 'released' };

/** Reserves, authorizes once and sends once; every stop before the send leaves the call unsent. */
async function dispatch(call: TracedCall): Promise<ModelCallResult> {
  call.span.setAttribute('offscreen.model_call.dispatch', 'not_sent');
  const wire = await stableWire(call);
  if (wire === undefined) {
    return { kind: 'failed', reason: 'model_failure' };
  }
  const reserved = await reserve(call, wire);
  if (reserved.kind !== 'reserved') {
    return reserved;
  }
  const { usageAttemptId } = reserved;
  call.span.setAttribute(
    'offscreen.model_call.try',
    attemptOf(call.row.reservationKey),
  );
  const stopped = await stopBeforeSend(call, usageAttemptId);
  if (stopped !== undefined) {
    return stopped;
  }
  return afterAuthorization(
    call,
    usageAttemptId,
    wire,
    await authorize(call, usageAttemptId),
  );
}

const sendable = (row: Row) =>
  row.state === 'recorded' || row.state === 'reserved';

/** A call with the span that reports it (MEX-53). */
type TracedCall = Call & { readonly span: Span };

async function runCall(
  deps: ModelCallDeps,
  input: ModelCallInput,
  span: Span,
): Promise<ModelCallResult> {
  // Before any lock, write, read of text or send (MEX-3).
  await assertScope(deps.db, input.operationId, input.scope.id);
  let row;
  try {
    row = await rowToRun(deps, input);
  } catch (error) {
    if (error instanceof ScopeErased) {
      // The input could not be stored, so the call is not sent (MEX-2).
      return { kind: 'failed', reason: 'cancelled' };
    }
    throw error;
  }
  if (row === undefined) {
    return { kind: 'failed', reason: 'deadline' };
  }
  if (!sendable(row)) {
    span.setAttribute('offscreen.model_call.dispatch', 'replayed');
    return recover(deps, input);
  }
  if (
    row.state === 'recorded' &&
    deps.clock().getTime() >= Date.parse(row.deadline)
  ) {
    return { kind: 'failed', reason: 'deadline' };
  }
  return dispatch({ deps, input, row, span });
}

/** Sends the call once, or resolves it from its record; see `db/tables.ts` for the states (MEX-1). */
export function runModelCall(
  deps: ModelCallDeps,
  input: ModelCallInput,
): Promise<ModelCallResult> {
  return traceCall(input, (span) => runCall(deps, input, span));
}
