// The services of funded work, one instance for the tests, with each operation callable by name.
import type { Db, Tx } from '@offscreen/db';
import { AccountRepository } from '../../src/allowance/accounts/account.repository.js';
import { AccountService } from '../../src/allowance/accounts/account.service.js';
import { LimitRepository } from '../../src/allowance/limits/limit.repository.js';
import { LimitService } from '../../src/allowance/limits/limit.service.js';
import { MeterMovementRepository } from '../../src/allowance/meters/meter-movement.repository.js';
import { MeterRepository } from '../../src/allowance/meters/meter.repository.js';
import { DatabaseClockRepository } from '../../src/db/database-clock.repository.js';
import { createUsageServices } from '../../src/public/composition.index.js';
import type {
  FinanceLock,
  FinanceResult,
  OpenInput,
  UsageServices,
} from '../../src/public/composition.index.js';
import { AllocationRepository } from '../../src/spending/operations/allocation.repository.js';
import { OperationRepository } from '../../src/spending/operations/operation.repository.js';
import type { HeadroomInput } from '../../src/spending/operations/operation.schema.js';
import { OperationService } from '../../src/spending/operations/operation.service.js';

export type * from '../../src/public/composition.index.js';

export const services = createUsageServices();
const movements = new MeterMovementRepository();
const { accounts, operations, attempts, settlement, reports } = services;

export const lockPayer: UsageServices['accounts']['lockPayer'] =
  accounts.lockPayer.bind(accounts);
export const findOperation = reports.findOperation.bind(reports);
export const openOperation = operations.openOperation.bind(operations);
export const checkHeadroom = operations.checkHeadroom.bind(operations);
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
export const moveMeters = movements.moveMeters.bind(movements);

export async function financeTransaction<T>(
  db: Db,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<FinanceResult<T>> {
  return await services.finance.financeTransaction(db, body);
}

export async function openOperationAt(
  tx: Tx,
  fin: FinanceLock,
  input: OpenInput,
  at: string,
): ReturnType<OperationService['openOperation']> {
  return await createOperationsAt(at).openOperation(tx, fin, input);
}

export async function checkHeadroomAt(
  tx: Tx,
  fin: FinanceLock,
  input: HeadroomInput,
  at: string,
): ReturnType<OperationService['checkHeadroom']> {
  return await createOperationsAt(at).checkHeadroom(tx, fin, input);
}

/** An operation service whose clock reads `at`, for a chosen admission time. */
function createOperationsAt(at: string): OperationService {
  const payers = new AccountRepository();
  return new OperationService(
    new OperationRepository(),
    new AllocationRepository(movements),
    new AccountService(payers),
    new LimitService(
      new LimitRepository(),
      new MeterRepository(),
      payers,
      new DatabaseClockRepository(),
    ),
    { readTime: () => Promise.resolve(at) },
  );
}
