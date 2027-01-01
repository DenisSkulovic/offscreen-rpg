import { storedRows } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import type { DueReconciliation } from '../../src/spending/settlement/settlement.repository.js';
import {
  AT,
  ATTEMPT,
  ATTEMPT_UPDATE,
  CLOCK_READ,
  makeAllocationLock,
  makeAllocationUpdate,
  makeAttemptLock,
  makeOperationLock,
  makeRead,
  OPERATION,
  ROUTE,
  SETTLEMENT_INSERT,
} from './scripted-ledger.js';
import type { WrittenRow } from './written-rows.js';

/** What settling, correcting and claiming read and write, and the settlement record of `ATTEMPT`. */

type Row = Readonly<Record<string, unknown>>;

/** What is read of an attempt that is not there, was not sent, or was not settled. */
export const MISSING = [makeAttemptLock('none')];
export const RESERVED = makeReportReads({ state: 'reserved' });
export const UNSETTLED = [
  makeAttemptLock({ state: 'authorized' }),
  { ...CLOCK_READ, optional: true },
];

/** A call that was sent. */
export const SENT = { state: 'authorized' };

/** A cost of 100 worked out by the caller, whose record is due to be read. */
export const ESTIMATE = {
  state: 'settled',
  cost_usd: '0.0001',
  cost_microusd: '100',
  cost_basis: 'estimated',
  effect_id: 'gen-1',
  ended_at: '2026-12-22T09:00:00.000Z',
  reconcile_after: '2026-12-22T09:30:00.000Z',
};

/**
 * The attempt, and whether another attempt of the provider holds the identity `gen-1`. An attempt
 * that holds it already takes no lock of it (USG-312).
 */
export function makeReportReads(
  attempt: Row,
  effect: 'free' | 'claimed' = 'free',
): readonly ExpectedStatement[] {
  return [
    makeAttemptLock(attempt),
    ...(attempt.effect_id === 'gen-1' ? [] : [makeEffectLock('free')]),
    makeEffectRead(effect),
  ];
}

/** The try at the identity `gen-1`, which another transaction may be recording. */
export function makeEffectLock(found: 'free' | 'recording'): ExpectedStatement {
  return {
    statement: /pg_try_advisory_xact_lock\( \$1, hashtext \(\$2\) \)/,
    values: [714_092_635, JSON.stringify([ROUTE.provider, 'gen-1'])],
    answer: [{ taken: found === 'free' }],
    times: 1,
  };
}

export function makeEffectRead(effect: 'free' | 'claimed'): ExpectedStatement {
  return makeRead(
    /from "usage_attempt" where \(.*"provider" = \$1 and .*"effect_id" = \$2 and .*"id" <> \$3\)$/,
    [ROUTE.provider, 'gen-1', ATTEMPT],
    effect === 'claimed' ? [{ id: 'another-attempt' }] : [],
  );
}

/** A due read as a claim answers it. */
export function makeDue(attemptId: string): DueReconciliation {
  return {
    attemptId,
    effectId: `identity of ${attemptId}`,
    ...ROUTE,
    host: 'host-a',
    amountMicrousd: 200n,
    endedAt: AT,
  };
}

/** The due reads of a provider, the longest due first, ties by id; the driver gives an amount as text. */
export function makeDueRead(attemptIds: readonly string[]): ExpectedStatement {
  return {
    statement:
      /from "usage_attempt" where \(.*"provider" = \$1 and .*"reconcile_after" <= now\(\)\) order by .*"reconcile_after" asc, .*"id" asc limit \$2 for update skip locked$/,
    values: [ROUTE.provider, 10],
    answer: attemptIds.map((attemptId) => ({
      ...makeDue(attemptId),
      amountMicrousd: '200',
    })),
    times: 1,
  };
}

/** Everything a settlement of `attempt` reads and writes when its cost is booked or corrected. */
export function makeSettling(
  attempt: Row,
  operation?: Row,
  effect?: 'free' | 'claimed',
): readonly ExpectedStatement[] {
  return [...makeReportReads(attempt, effect), ...makeBooking(operation)];
}

/** What booking a cost, or replacing it, reads of the operation and writes. */
export function makeBooking(operation: Row = {}): readonly ExpectedStatement[] {
  return [
    makeOperationLock(operation),
    makeAllocationLock(),
    ATTEMPT_UPDATE,
    makeAllocationUpdate(),
    SETTLEMENT_INSERT,
  ];
}

/** A booking for which one row it needs is not there. */
export function makeLosingBooking(
  lost: 'operation' | 'allocation' | 'update' | 'correction',
): readonly ExpectedStatement[] {
  // A correction needs both rows before it writes anything.
  if (lost === 'correction') {
    return [makeOperationLock(), makeAllocationLock('none')];
  }
  if (lost === 'operation') {
    return [makeOperationLock('none')];
  }
  const found = [makeOperationLock(), ATTEMPT_UPDATE];
  return lost === 'allocation'
    ? [...found, makeAllocationLock('none')]
    : [
        ...found,
        makeAllocationLock(),
        { ...makeAllocationUpdate(), answer: storedRows([]) },
      ];
}

/** A change of the attempt's own row as it is written. */
export function makeAttemptWrite(changes: Row): WrittenRow {
  return { write: 'update usage_attempt', row: { id: ATTEMPT, ...changes } };
}

/** The attempt's row once its cost is booked; what a case does not say is a plain reported charge. */
export function makeBookedWrite(changes: Row): WrittenRow {
  return makeAttemptWrite({
    state: 'settled',
    effect_id: 'gen-1',
    measurements: null,
    cost_basis: 'reported',
    reconcile_after: null,
    ended_at: 'now()',
    ...changes,
  });
}

/** A change of the allocation's money as it is written. */
export function makeAllocationWrite(changes: Row): WrittenRow {
  return {
    write: 'update usage_allocation',
    row: { operation_id: OPERATION, ...ROUTE, ...changes },
  };
}

/** A line of the settlement record as it is written; what a case does not say is a plain charge. */
export function makeEntry(changes: Row): WrittenRow {
  return {
    write: 'insert usage_settlement',
    row: {
      attempt_id: ATTEMPT,
      seq: 1,
      effect_id: 'gen-1',
      basis: 'reported',
      measurements: null,
      price_list: null,
      reporter: 'runtime',
      recorded_at: 'default',
      ...changes,
    },
  };
}
