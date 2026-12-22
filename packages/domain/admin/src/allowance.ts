import {
  createAccount,
  readAccountUsage,
  setLimit,
} from '@offscreen/usage/administration';
import {
  refused,
  type AdminCaller,
  type AdminDependencies,
  type AdminRefusalCode,
  type AdminResult,
} from './authorization.js';
import { runChange, type UsageChange } from './change.js';
import { inStep, type ReportFailure } from './failures.js';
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

/** A named account ID must be the target user's: accounts are never deleted or moved. */
async function notTheirs(
  { usageDb }: AdminDependencies,
  userId: string,
  { accountId, mode }: SetAllowance,
): Promise<AdminRefusalCode | undefined> {
  if (accountId === null) {
    return undefined;
  }
  const usage = await inStep(
    'account-lookup',
    readAccountUsage(usageDb, { userId, mode }),
  );
  return usage.status === 'account' && usage.accountId === accountId
    ? undefined
    : 'allowance_unavailable';
}

/** The account, created in this transaction when the command names none, then its limit. */
const writeLimit =
  (
    actorId: string,
    { targetUserId, commandId, ...body }: SetAllowanceCommand,
  ): UsageChange['write'] =>
  async (tx, fin) => {
    let { accountId } = body;
    if (accountId === null) {
      const account = await createAccount(tx, fin, targetUserId);
      if (account.status !== 'account') {
        return account;
      }
      accountId = account.accountId;
    }
    return setLimit(tx, fin, {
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
      action: 'account.allowance.set',
      commandId,
      step: 'allowance-write',
      refusals: REFUSALS,
      conflictCode: 'allowance_command_conflict',
      precheck: () => notTheirs(dependencies, targetUserId, body.data),
      write: writeLimit(caller.actorId, {
        ...body.data,
        targetUserId,
        commandId,
      }),
    },
    reportFailure,
  );
}
