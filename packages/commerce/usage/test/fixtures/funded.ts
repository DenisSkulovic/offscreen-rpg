// The services of funded work, one instance for the tests, with each operation callable by name.
import type { Db, Tx } from '@offscreen/db';
import { AccountRepository } from '../../src/accounts/account.repository.js';
import { AccountService } from '../../src/accounts/account.service.js';
import {
  createUsageServices,
  type FinanceLock,
  type OpenInput,
  type UsageServices,
} from '../../src/composition/index.js';
import { DatabaseClockRepository } from '../../src/finance/database-clock.repository.js';
import { LimitRepository } from '../../src/limits/limit.repository.js';
import { LimitService } from '../../src/limits/limit.service.js';
import { MeterRepository } from '../../src/meters/meter.repository.js';
import { OperationRepository } from '../../src/operations/operation.repository.js';
import { OperationService } from '../../src/operations/operation.service.js';
import type { HeadroomInput } from '../../src/operations/operation.schema.js';

export type * from '../../src/composition/index.js';

export const services = createUsageServices();
const meters = new MeterRepository();
const { admission, operations, attempts, settlement } = services;
const { reconciliation, clearance, payers, reads } = services;

export const financeTransaction = <T>(
  db: Db,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
) => services.finance.financeTransaction(db, body);

export const lockPayer: UsageServices['payers']['lockPayer'] =
  payers.lockPayer.bind(payers);
export const readOperation = reads.readOperation.bind(reads);
export const openOperation = admission.openOperation.bind(admission);

/** An operation service on the given clock, for what consumers are not given: the headroom check and a chosen admission time. */
function createOperations(
  clock: Pick<DatabaseClockRepository, 'readTime'>,
): OperationService {
  const accounts = new AccountRepository();
  return new OperationService(
    new OperationRepository(meters),
    new AccountService(accounts),
    new LimitService(
      new LimitRepository(),
      meters,
      accounts,
      new DatabaseClockRepository(),
    ),
    clock,
  );
}
const operationsNow = createOperations(new DatabaseClockRepository());
export const checkHeadroom = operationsNow.checkHeadroom.bind(operationsNow);

/** The same service with a clock that reads `at`. */
const createOperationsAt = (at: string) =>
  createOperations({ readTime: () => Promise.resolve(at) });
export const openOperationAt = (
  tx: Tx,
  fin: FinanceLock,
  input: OpenInput,
  at: string,
) => createOperationsAt(at).openOperation(tx, fin, input);
export const checkHeadroomAt = (
  tx: Tx,
  fin: FinanceLock,
  input: HeadroomInput,
  at: string,
) => createOperationsAt(at).checkHeadroom(tx, fin, input);
export const bindExecution = operations.bindExecution.bind(operations);
export const closeOperation = operations.closeOperation.bind(operations);
export const reserveAttempt = attempts.reserveAttempt.bind(attempts);
export const authorizeAttempt = attempts.authorizeAttempt.bind(attempts);
export const releaseAttempt = attempts.releaseAttempt.bind(attempts);
export const recordEffect = settlement.recordEffect.bind(settlement);
export const settleAttempt = settlement.settleAttempt.bind(settlement);
export const claimReconciliations =
  reconciliation.claimReconciliations.bind(reconciliation);
export const correctAttempt =
  reconciliation.correctAttempt.bind(reconciliation);
export const postponeReconciliation =
  reconciliation.postponeReconciliation.bind(reconciliation);
export const deliverability = clearance.deliverability.bind(clearance);
export const attemptClearance = clearance.attemptClearance.bind(clearance);
export const moveMeters = meters.moveMeters.bind(meters);
