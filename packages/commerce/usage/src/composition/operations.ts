import { lockPayer } from '../accounts.js';
import { openOperation } from '../admission.js';
import {
  authorizeAttempt,
  releaseAttempt,
  reserveAttempt,
} from '../attempts.js';
import { attemptClearance, deliverability } from '../clearance.js';
import { bindExecution, closeOperation } from '../operations.js';
import { readOperation } from '../reads.js';
import {
  claimReconciliations,
  correctAttempt,
  postponeReconciliation,
} from '../reconciliation.js';
import { recordEffect, settleAttempt } from '../settlement.js';
import { financeTransaction } from '../transaction.js';

/** What a consumer of funded work asks of Usage. */
const operations = {
  attemptClearance,
  authorizeAttempt,
  bindExecution,
  claimReconciliations,
  closeOperation,
  correctAttempt,
  deliverability,
  financeTransaction,
  lockPayer,
  openOperation,
  postponeReconciliation,
  readOperation,
  recordEffect,
  releaseAttempt,
  reserveAttempt,
  settleAttempt,
} as const;

export type UsageOperations = typeof operations;

/**
 * The operations a consumer was given, else the real ones (USG-54). A consumer takes them as an
 * optional `usage`, which only its tests set, to `fakeUsage` of `@offscreen/usage/testing`.
 */
export const usageOf = (given: {
  readonly usage?: UsageOperations | undefined;
}): UsageOperations => given.usage ?? operations;
