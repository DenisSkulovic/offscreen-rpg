import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { PreparedWire } from '@offscreen/models/execution';
import { StoryErased } from '../text.js';
import { storyModelCall } from '../db/tables/records.js';
import { resolveAccepted, settle } from './settle.js';
import { loadRow, record } from './store.js';
import { authorize, release, reserve, workLimit } from './transitions.js';
import {
  attemptOf,
  keyOf,
  type Call,
  type ModelCallDeps,
  type ModelCallInput,
  type ModelCallResult,
  type Row,
} from './types.js';

export * from './types.js';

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
  switch (row.state) {
    case 'accepted':
      return resolveAccepted({ deps, input, row });
    case 'settled':
      return { kind: 'failed', reason: 'model_failure' };
    case 'released':
      return { kind: 'released' };
    default:
      return { kind: 'held' };
  }
}

/** The row to run: recorded first, or reset for another try of a call proven unsent. */
async function rowToRun(deps: ModelCallDeps, input: ModelCallInput) {
  const row = await loadRow(deps.db, input);
  if (row === undefined) {
    return deps.clock() >= input.deadline ? undefined : record(deps, input);
  }
  if (row.state !== 'released') {
    return row;
  }
  const [reset] = await deps.db
    .update(storyModelCall)
    .set({
      state: 'recorded',
      reservationKey: keyOf(input, attemptOf(row.reservationKey) + 1),
      physicalAttemptKey: null,
    })
    .where(
      and(eq(storyModelCall.id, row.id), eq(storyModelCall.state, 'released')),
    )
    .returning();
  return reset ?? loadRow(deps.db, input);
}

const digestOfBytes = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');

/** Sends once under one permit that matches the exact wire, then settles. */
async function send(
  call: Call,
  usageAttemptId: string,
  wire: PreparedWire,
): Promise<ModelCallResult> {
  const { deps, input, row } = call;
  let permit = true;
  const outcome = await deps.invoker.invoke(input.request, {
    deadlineAt: Date.parse(row.deadline),
    consume: (bytes) => {
      const allowed = permit && digestOfBytes(bytes) === wire.sha256;
      permit = false;
      return allowed;
    },
  });
  if (!outcome.possiblySent) {
    // Models proved nothing was sent, so Usage releases the authorized reservation (USG-21).
    return (await release(call, usageAttemptId, 'authorized'))
      ? { kind: 'released' }
      : { kind: 'held' };
  }
  const settled = await settle(
    call,
    usageAttemptId,
    outcome,
    input.request.abortSignal.aborted,
  );
  return settled === 'changed' ? recover(deps, input) : settled;
}

/** A stable wire, or none: the request is serialized twice and must give identical bytes. */
async function stableWire(call: Call) {
  const { invoker } = call.deps;
  const wire = await invoker.prepareWire(call.input.request);
  const again = await invoker.prepareWire(call.input.request);
  return wire.sha256 === again.sha256 ? wire : undefined;
}

/** A call that reached its cutoff or was cancelled before its send is released, never sent. */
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

/** Reserves, authorizes once and sends once; every stop before the send leaves the call unsent. */
async function dispatch(call: Call): Promise<ModelCallResult> {
  const wire = await stableWire(call);
  if (wire === undefined) {
    return { kind: 'failed', reason: 'model_failure' };
  }
  const reserved = await reserve(call, wire);
  if (reserved.kind !== 'reserved') {
    return reserved;
  }
  const { usageAttemptId } = reserved;
  const stopped = await stopBeforeSend(call, usageAttemptId);
  if (stopped !== undefined) {
    return stopped;
  }
  const granted = await authorize(call, usageAttemptId);
  if (granted.kind === 'refused') {
    return granted.reason === 'attempts_exhausted' ||
      granted.reason === 'envelope_exceeded'
      ? workLimit(granted.reason)
      : { kind: 'released' };
  }
  return granted.kind === 'unknown'
    ? { kind: 'held' }
    : send(call, usageAttemptId, wire);
}

const sendable = (row: Row) =>
  row.state === 'recorded' || row.state === 'reserved';

/** Sends the call once, or resolves it from its record; see `types.ts` for the states. */
export async function runModelCall(
  deps: ModelCallDeps,
  input: ModelCallInput,
): Promise<ModelCallResult> {
  let row;
  try {
    row = await rowToRun(deps, input);
  } catch (error) {
    if (error instanceof StoryErased) {
      // The input could not be stored, so the call is not sent (SP-204).
      return { kind: 'failed', reason: 'cancelled' };
    }
    throw error;
  }
  if (row === undefined) {
    return { kind: 'failed', reason: 'deadline' };
  }
  if (!sendable(row)) {
    return recover(deps, input);
  }
  if (
    row.state === 'recorded' &&
    deps.clock().getTime() >= Date.parse(row.deadline)
  ) {
    return { kind: 'failed', reason: 'deadline' };
  }
  return dispatch({ deps, input, row });
}
