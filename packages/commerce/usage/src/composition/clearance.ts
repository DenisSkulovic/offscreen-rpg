import { z } from 'zod';
import {
  findLane,
  findOperationById,
  listAttempts,
  listIncidents,
  readTotals,
  type IncidentRow,
  type Tx,
} from '../db/queries.js';
import { incidentUnresolved } from '../operations.js';
import { assertActive, type FinanceLock } from './finance.js';

/*
 * Finance clearance for publication: the operation is closed, nothing is in
 * flight or unknown, no hold is unresolved and nothing is pending. `settled`
 * disposition alone is never the answer.
 */

export type ClearanceBlock =
  | 'operation_missing'
  | 'lane_missing'
  | 'operation_open'
  | 'attempt_in_flight'
  | 'open_incident'
  | 'pending_nonzero';

export type ClearanceResult =
  | { readonly status: 'cleared' }
  | { readonly status: 'blocked'; readonly reason: ClearanceBlock };

const IN_FLIGHT = new Set(['reserved', 'dispatch_committed', 'uncertain']);

export interface ClearanceFacts {
  readonly closedToNew: boolean;
  readonly attemptStates: readonly string[];
  readonly incidents: readonly IncidentRow[];
  readonly lane: { readonly lastResumeRevision: bigint };
  readonly pendingMicrousd: bigint;
}

/** The ordered decision over exact facts; the first applicable reason wins. */
export function clearanceOf(facts: ClearanceFacts): ClearanceResult {
  if (!facts.closedToNew) {
    return { status: 'blocked', reason: 'operation_open' };
  }
  if (facts.attemptStates.some((state) => IN_FLIGHT.has(state))) {
    return { status: 'blocked', reason: 'attempt_in_flight' };
  }
  if (facts.incidents.some((item) => incidentUnresolved(item, facts.lane))) {
    return { status: 'blocked', reason: 'open_incident' };
  }
  if (facts.pendingMicrousd !== 0n) {
    return { status: 'blocked', reason: 'pending_nonzero' };
  }
  return { status: 'cleared' };
}

/** Read-only: exact facts under the caller's finance transaction, then the ordered decision. */
export async function publicationClearance(
  tx: Tx,
  fin: FinanceLock,
  operationId: string,
): Promise<ClearanceResult> {
  assertActive(fin, tx);
  if (!z.uuid().safeParse(operationId).success) {
    return { status: 'blocked', reason: 'operation_missing' };
  }
  const operation = await findOperationById(tx, operationId);
  if (operation === undefined) {
    return { status: 'blocked', reason: 'operation_missing' };
  }
  const lane = await findLane(tx, operation.laneId);
  if (lane === undefined) {
    return { status: 'blocked', reason: 'lane_missing' };
  }
  const totals = await readTotals(tx, operation.id);
  if (totals === undefined) {
    return { status: 'blocked', reason: 'operation_missing' };
  }
  const attempts = await listAttempts(tx, operation.id);
  const incidents = await listIncidents(tx, operation.id);
  return clearanceOf({
    closedToNew: operation.closedToNewAt !== null,
    attemptStates: attempts.map((attempt) => attempt.state),
    incidents,
    lane,
    pendingMicrousd: totals.pending,
  });
}
