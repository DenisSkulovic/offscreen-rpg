// The services of funded work, one instance for the tests, with each operation callable by name.
import type { Db, Tx } from '@offscreen/db';
import {
  createUsageServices,
  type FinanceLock,
  type UsageServices,
} from '../../src/composition/index.js';
import { MeterRepository } from '../../src/meters/meter.repository.js';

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
export const openOperationAt = admission.openOperationAt.bind(admission);
export const checkHeadroom = admission.checkHeadroom.bind(admission);
export const checkHeadroomAt = admission.checkHeadroomAt.bind(admission);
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
