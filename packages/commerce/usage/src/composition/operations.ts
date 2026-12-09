import { authorizeDispatchIn } from '../dispatch.js';
import {
  closeIn,
  inspectIn,
  openIn,
  parseClose,
  parseInspect,
  parseOpen,
  parseReserve,
  releaseReservedIn,
  reserveIn,
  type CloseResult,
  type OpenResult,
  type ReleaseReservedResult,
  type ReserveResult,
  type TrustedClose,
  type TrustedContext,
} from '../operations.js';
import {
  observeIn,
  parseObservation,
  type ObserveResult,
} from '../settlement.js';
import type { Tx } from '../db/queries.js';
import type {
  Admission,
  AttemptBinding,
  OperationInspection,
  OperationLocator,
  Quote,
  ReadScope,
} from '../schemas.js';
import type { Correlation, TrustedEvidenceSource } from '../settlement.js';
import type { Observation } from '../schemas.js';
import { type FinanceLock } from './finance.js';
import { runRefSchema, type RunRef } from './run.js';

/*
 * Transaction-scoped forms of the owner transitions. Each one takes the caller's
 * `tx` and the `FinanceLock` handle `financeTransaction` gave it, performs no
 * network call, opens no transaction and never takes the finance lock itself. A
 * refusal is returned before the first write; the caller decides whether to commit
 * or throw. These are the same cores the standalone operations run.
 */

const INVALID_INPUT = { status: 'denied', reason: 'invalid_input' } as const;

/** The caller's Run, validated once; a malformed Run refuses with no read or write. */
const withRun = <T>(
  run: RunRef,
  work: (checked: RunRef) => Promise<T>,
): Promise<T | typeof INVALID_INPUT> => {
  const parsed = runRefSchema.safeParse(run);
  return parsed.success ? work(parsed.data) : Promise.resolve(INVALID_INPUT);
};

export async function openOperation(
  tx: Tx,
  fin: FinanceLock,
  context: TrustedContext,
  input: Admission,
): Promise<OpenResult> {
  const parsed = parseOpen(input);
  return 'status' in parsed ? parsed : openIn(tx, fin, context, parsed);
}

export function reserveAttempt(
  tx: Tx,
  fin: FinanceLock,
  context: TrustedContext,
  run: RunRef,
  operationId: string,
  binding: AttemptBinding,
  quote: Quote,
): Promise<ReserveResult> {
  const parsed = parseReserve(operationId, binding, quote);
  if ('status' in parsed) {
    return Promise.resolve(parsed);
  }
  return withRun(run, (checked) =>
    reserveIn(tx, fin, context, parsed, checked),
  );
}

export function authorizeDispatch(
  tx: Tx,
  fin: FinanceLock,
  context: TrustedContext,
  run: RunRef,
  attemptId: string,
  exactBinding: AttemptBinding,
  deadline: string,
) {
  return withRun(run, (checked) =>
    authorizeDispatchIn(
      tx,
      fin,
      context,
      checked,
      attemptId,
      exactBinding,
      deadline,
    ),
  );
}

export function observeAttempt(
  tx: Tx,
  fin: FinanceLock,
  trusted: TrustedEvidenceSource,
  run: RunRef,
  attemptId: string,
  correlation: Correlation,
  observation: Observation,
): Promise<ObserveResult> {
  const parsed = parseObservation(attemptId, correlation, observation);
  if ('status' in parsed) {
    return Promise.resolve(parsed);
  }
  return withRun(run, (checked) =>
    observeIn(tx, fin, trusted, parsed, checked),
  );
}

export function releaseReserved(
  tx: Tx,
  fin: FinanceLock,
  run: RunRef,
  attemptId: string,
  reason: string,
): Promise<ReleaseReservedResult> {
  return withRun(run, (checked) =>
    releaseReservedIn(tx, fin, checked, attemptId, reason),
  );
}

export async function closeOperation(
  tx: Tx,
  fin: FinanceLock,
  trusted: TrustedClose,
  operationId: string,
  reason: string,
): Promise<CloseResult> {
  const parsed = parseClose(trusted, operationId, reason);
  return 'status' in parsed ? parsed : closeIn(tx, fin, parsed);
}

/** `null` is the one bounded refusal for missing, foreign or malformed. */
export async function inspectOperation(
  tx: Tx,
  fin: FinanceLock,
  locator: OperationLocator,
  scope: ReadScope,
): Promise<OperationInspection | null> {
  const parsed = parseInspect(locator, scope);
  return parsed === null ? null : inspectIn(tx, fin, parsed);
}
