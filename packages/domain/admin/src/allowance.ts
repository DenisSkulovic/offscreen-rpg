import {
  refused,
  type AdminCaller,
  type AdminDependencies,
  type AdminRefusalCode,
  type AdminResult,
} from './authorization.js';
import { runChange, type UsageChange } from './change.js';
import type { ReportFailure } from './failures.js';
import {
  lowercaseUuidSchema,
  setAllowanceSchema,
  type AllowanceReceipt,
  type SetAllowance,
} from './schemas.js';

/*
 * Setting one account's lifetime limit in one mode, creating the account with its first one.
 */

export type SetAllowanceCommand = SetAllowance &
  Readonly<{ targetUserId: string; commandId: string }>;

const REFUSALS = new Map<string, AdminRefusalCode>([
  ['version_mismatch', 'allowance_revision_mismatch'],
  ['account_missing', 'allowance_unavailable'],
  ['invalid_input', 'invalid_request'],
  ['busy', 'unavailable'],
  ['transaction_failed', 'unavailable'],
]);

/** The account, created in this transaction when the command names none, then its limit. */
const writeLimit =
  (
    { usage }: AdminDependencies,
    actorId: string,
    { targetUserId, commandId, ...body }: SetAllowanceCommand,
  ): UsageChange['write'] =>
  async (tx, fin) => {
    let { accountId } = body;
    if (accountId === null) {
      const account = await usage.accounts.createAccount(tx, fin, targetUserId);
      if (account.status !== 'account') {
        return account;
      }
      accountId = account.accountId;
    }
    return usage.limits.setLimit(tx, fin, {
      changeId: commandId,
      mode: body.mode,
      accountId,
      window: 'lifetime',
      amountMicrousd: BigInt(body.limitMicrousd),
      expectedVersion:
        body.expectedVersion === null ? null : Number(body.expectedVersion),
      operatorId: actorId,
      reason: body.reason,
    });
  };

export function setAllowance(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  command: SetAllowanceCommand,
  reportFailure: ReportFailure,
): Promise<AdminResult<AllowanceReceipt>> {
  const { targetUserId, commandId, ...change } = command;
  const body = setAllowanceSchema.safeParse(change);
  if (!body.success || !lowercaseUuidSchema.safeParse(commandId).success) {
    return Promise.resolve(refused('invalid_request'));
  }
  return runChange(
    dependencies,
    caller,
    {
      targetUserId,
      accountId: body.data.accountId,
      action: 'account.allowance.set',
      commandId,
      step: 'allowance-write',
      refusals: REFUSALS,
      conflictCode: 'allowance_command_conflict',
      write: writeLimit(dependencies, caller.actorId, {
        ...body.data,
        targetUserId,
        commandId,
      }),
    },
    reportFailure,
  );
}
