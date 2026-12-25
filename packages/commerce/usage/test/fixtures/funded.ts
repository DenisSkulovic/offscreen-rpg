// The services of funded work, one instance for the tests, with each operation callable by name.
import type { Db, Tx } from '@offscreen/db';
import { AccountRepository } from '../../src/allowance/accounts/account.repository.js';
import { AccountService } from '../../src/allowance/accounts/account.service.js';
import {
  createUsageServices,
  type FinanceLock,
  type OpenInput,
  type UsageServices,
} from '../../src/public/composition.index.js';
import { DatabaseClockRepository } from '../../src/db/database-clock.repository.js';
import { LimitRepository } from '../../src/allowance/limits/limit.repository.js';
import { LimitService } from '../../src/allowance/limits/limit.service.js';
import { MeterRepository } from '../../src/allowance/meters/meter.repository.js';
import { AllocationRepository } from '../../src/spending/operations/allocation.repository.js';
import { OperationRepository } from '../../src/spending/operations/operation.repository.js';
import { OperationService } from '../../src/spending/operations/operation.service.js';
import type { HeadroomInput } from '../../src/spending/operations/operation.schema.js';

export type * from '../../src/public/composition.index.js';

export const services = createUsageServices();
const meters = new MeterRepository();
const { accounts, operations, attempts, settlement, reports } = services;

export const financeTransaction = <T>(
  db: Db,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
) => services.finance.financeTransaction(db, body);

export const lockPayer: UsageServices['accounts']['lockPayer'] =
  accounts.lockPayer.bind(accounts);
export const findOperation = reports.findOperation.bind(reports);
export const openOperation = operations.openOperation.bind(operations);

/** An operation service on the given clock, for a chosen admission time. */
function createOperations(
  clock: Pick<DatabaseClockRepository, 'readTime'>,
): OperationService {
  const accounts = new AccountRepository();
  return new OperationService(
    new OperationRepository(),
    new AllocationRepository(meters),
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
export const checkHeadroom = operations.checkHeadroom.bind(operations);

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
  settlement.claimReconciliations.bind(settlement);
export const correctAttempt = settlement.correctAttempt.bind(settlement);
export const postponeReconciliation =
  settlement.postponeReconciliation.bind(settlement);
export const readDeliverability =
  operations.readDeliverability.bind(operations);
export const readAttemptClearance =
  attempts.readAttemptClearance.bind(attempts);
export const moveMeters = meters.moveMeters.bind(meters);
