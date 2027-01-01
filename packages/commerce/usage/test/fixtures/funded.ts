// The services of funded work, one instance for the tests, with each operation callable by name.
import { sql } from 'drizzle-orm';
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
  NamedPayer,
  OpenInput,
  UsageServices,
} from '../../src/public/composition.index.js';
import { AllocationRepository } from '../../src/spending/operations/allocation.repository.js';
import { OperationRepository } from '../../src/spending/operations/operation.repository.js';
import type { CheckOpeningInput } from '../../src/spending/operations/operation.schema.js';
import { FinanceLockRepository } from '../../src/transaction/finance-lock.repository.js';
import { FinanceTransactionService } from '../../src/transaction/finance-transaction.service.js';
import { createFinanceByPayersAlone } from '../../src/testing/index.js';
import { OperationService } from '../../src/spending/operations/operation.service.js';

export type * from '../../src/public/composition.index.js';

export const services = createUsageServices();
const movements = new MeterMovementRepository();
const { accounts, operations, attempts, settlement, reports } = services;

export const lockPayer: UsageServices['accounts']['lockPayer'] =
  accounts.lockPayer.bind(accounts);
export const findOperation = reports.findOperation.bind(reports);
export const openOperation = operations.openOperation.bind(operations);
export const checkOpening = operations.checkOpening.bind(operations);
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

const locks = new FinanceLockRepository();

/** Every account there is, for the cases that are not about who pays. */
async function lockEverybody(tx: Tx): Promise<readonly string[]> {
  const { rows } = await tx.execute<{ readonly id: string }>(sql`
    SELECT
      id
    FROM
      usage_account
    ORDER BY
      id
    FOR NO KEY UPDATE
  `);
  return rows.map(({ id }) => id);
}

const forEverybody = new FinanceTransactionService({
  limitWait: (tx) => locks.limitWait(tx),
  takeLock: (tx) => locks.takeLock(tx),
  lockPayers: lockEverybody,
  restoreWait: (tx, wait) => locks.restoreWait(tx, wait),
});

/** Usage's transaction as it will be once the one lock is gone: only the payers' rows are locked. */
export const withoutTheOneLock = createFinanceByPayersAlone();

/** Runs `body` for the named payer, or holding every payer where the case is not about that. */
export async function financeTransaction<T>(
  db: Db,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
  payer?: NamedPayer,
): Promise<FinanceResult<T>> {
  return payer === undefined
    ? await forEverybody.financeTransaction(db, 'nobody', body)
    : await services.finance.financeTransaction(db, payer, body);
}

export async function openOperationAt(
  tx: Tx,
  fin: FinanceLock,
  input: OpenInput,
  at: string,
): ReturnType<OperationService['openOperation']> {
  return await createOperationsAt(at).openOperation(tx, fin, input);
}

export async function checkOpeningAt(
  tx: Tx,
  _fin: FinanceLock,
  input: CheckOpeningInput,
  at: string,
): ReturnType<OperationService['checkOpening']> {
  return await createOperationsAt(at).checkOpening(tx, input);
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
