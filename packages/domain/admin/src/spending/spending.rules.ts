import {
  lowercaseUuidSchema,
  setAllowanceSchema,
  setFreezeSchema,
  setPlatformFreezeSchema,
  type AdminRefusalCode,
} from '../schemas/index.js';
import { refused, succeeded } from '../access/admin-result.mapper.js';
import type { AdminResult } from '../access/admin-result.types.js';
import type {
  ChangeRefusals,
  FreezeChange,
  Receipt,
  SetAllowanceCommand,
  SetFreezeCommand,
  SetPlatformFreezeCommand,
  UsageAnswer,
  Written,
} from './spending.types.js';

export const ALLOWANCE_REFUSALS = new Map<string, AdminRefusalCode>([
  ['version_mismatch', 'allowance_revision_mismatch'],
  ['account_missing', 'allowance_unavailable'],
  ['invalid_input', 'invalid_request'],
  ['busy', 'unavailable'],
  ['transaction_failed', 'unavailable'],
]);
export const FREEZE_REFUSALS = new Map<string, AdminRefusalCode>([
  ['version_mismatch', 'freeze_revision_mismatch'],
  ['account_missing', 'not_available'],
  ['invalid_input', 'invalid_request'],
  ['busy', 'unavailable'],
  ['transaction_failed', 'unavailable'],
]);

/** The allowance command as validated, or undefined when it is not a command at all. */
export function parseAllowanceCommand({
  targetUserId,
  commandId,
  ...change
}: SetAllowanceCommand): SetAllowanceCommand | undefined {
  const body = setAllowanceSchema.safeParse(change);
  return body.success && lowercaseUuidSchema.safeParse(commandId).success
    ? { ...body.data, targetUserId, commandId }
    : undefined;
}

export function parseFreezeCommand({
  targetUserId,
  commandId,
  ...command
}: SetFreezeCommand): FreezeChange | undefined {
  const parsed = setFreezeSchema.safeParse(command);
  if (!parsed.success || !lowercaseUuidSchema.safeParse(commandId).success) {
    return undefined;
  }
  const { accountId, ...body } = parsed.data;
  return { target: { userId: targetUserId, accountId }, commandId, body };
}

export function parsePlatformFreezeCommand({
  commandId,
  ...command
}: SetPlatformFreezeCommand): FreezeChange | undefined {
  const parsed = setPlatformFreezeSchema.safeParse(command);
  return parsed.success && lowercaseUuidSchema.safeParse(commandId).success
    ? { target: null, commandId, body: parsed.data }
    : undefined;
}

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
