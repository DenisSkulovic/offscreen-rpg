import { refused, succeeded } from '../authorizing/admin-result.mapper.js';
import type { AdminResult } from '../authorizing/admin-result.types.js';
import type {
  ChangeRefusals,
  Receipt,
  UsageAnswer,
  Written,
} from './change.types.js';

/* Refusals a person can act on are not failures; these are. */
const FAILURE_REASONS = new Set(['busy', 'transaction_failed']);

/* Setting never retires; a retirement has no receipt, so it is not believed. */
const RECEIPT_STATUS = {
  set: 'applied',
  existing: 'sameCommand',
  retired: undefined,
} as const;

/** The code to log for an answer that is a failure, else undefined. */
export function findFailureCode(written: Written): string | undefined {
  if (written.status === 'commitUnknown') {
    return 'commit_unknown';
  }
  return written.status === 'denied' && FAILURE_REASONS.has(written.reason)
    ? written.reason
    : undefined;
}

/** What one Usage answer, from inside or around its transaction, means to the operator. */
export function decideChangeResult(
  change: ChangeRefusals,
  answer: Written | UsageAnswer,
): AdminResult<Receipt> {
  switch (answer.status) {
    case 'committed':
      return decideChangeResult(change, answer.value);
    case 'set':
    case 'existing':
    case 'retired': {
      const status = RECEIPT_STATUS[answer.status];
      return status
        ? succeeded({ status, version: String(answer.version) })
        : refused('outcome_unknown');
    }
    case 'denied':
      return refused(change.refusals.get(answer.reason) ?? 'outcome_unknown');
    case 'conflict':
      return refused(change.conflictCode);
    case 'commitUnknown':
      return refused('outcome_unknown');
  }
}
