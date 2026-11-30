/**
 * One-iteration reconciler action switch (CONSTRUCTION 4.2, RECOVERY reconciler).
 *
 * recovery.nextDue() owns selection and durable reservation; this applies exactly one action:
 * idle/settled -> no RPC; observe -> transport.observeBound then applyBoundObservation;
 * publish -> recovery.publish(exact ref, exact permit), and on failure one primary receipt reread
 * then finishPublication. No loop, no lock during RPC, one in-flight iteration per process.
 * An expired or non-positive observation budget is applied as 'unavailable' without any RPC so a
 * stale observation can never strand a publication window. Unknown outcome is never success.
 */
import {
  classifyFailure,
  type DueAction,
  type Recovery,
} from '@offscreen/story-execution/server';
import type { NativeTransport } from './transport.js';

export type ReconcileOutcome =
  | 'idle'
  | 'settled'
  | 'observed'
  | 'stale'
  | 'published'
  | 'finished'
  | 'disabled';

let inFlight = false;
const poisoned = new WeakSet<object>();

export async function runReconcileOnce(
  recovery: Recovery,
  transport: NativeTransport,
): Promise<ReconcileOutcome> {
  if (poisoned.has(transport)) return 'disabled';
  if (inFlight) return 'idle'; // one in-flight iteration; overlap does no work
  inFlight = true;
  try {
    const action: DueAction = await recovery.nextDue();
    switch (action.kind) {
      case 'idle':
        return 'idle';
      case 'settled':
        return 'settled';
      case 'observe':
        return await observe(recovery, transport, action);
      case 'publish':
        return await publish(recovery, action);
    }
  } catch (error) {
    if (poisoned.has(transport)) {
      await transport.drain().catch(() => undefined);
    }
    throw error;
  } finally {
    inFlight = false;
  }
}

async function observe(
  recovery: Recovery,
  transport: NativeTransport,
  action: Extract<DueAction, { kind: 'observe' }>,
): Promise<ReconcileOutcome> {
  const { snapshot, budgetMs } = action;
  let observation;
  if (Number.isFinite(budgetMs) && budgetMs > 0) {
    try {
      observation = await transport.observeBound(snapshot, budgetMs);
    } catch (error) {
      poisoned.add(transport); // contract failure; actual dependencies drain before release
      throw error;
    }
  } else {
    observation = { snapshot, kind: 'unavailable' as const };
  }
  return (await recovery.applyBoundObservation(observation)) === 'applied'
    ? 'observed'
    : 'stale';
}

async function publish(
  recovery: Recovery,
  action: Extract<DueAction, { kind: 'publish' }>,
): Promise<ReconcileOutcome> {
  const { result, permit } = action;
  try {
    await recovery.publish(result, permit);
    return 'published'; // success is the publish transaction's own commit; no second mutation
  } catch (error) {
    // Primary receipt reread, once, through the trusted read-only closure.
    try {
      if ((await recovery.readReceipt(result)) !== null) return 'published';
    } catch {
      // unreadable: leave the durable due and classify as unknown below
    }
    // Only a classified local refusal is a known pre-commit refusal. Everything else (DB
    // commit-unknown, transient, generic) is unknown: no success claim, no permit revival.
    const failure = classifyFailure(error, null);
    const outcome =
      failure.reason === 'db-transient' || failure.reason === 'internal-failure'
        ? 'unknown'
        : 'refused';
    await recovery.finishPublication(result, permit, outcome);
    return 'finished';
  }
}
