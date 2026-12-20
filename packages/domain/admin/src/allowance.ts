import { readUserSummaryForAdmin } from '@offscreen/authn';
import {
  financeTransaction,
  readAccountUsage,
  setLimit,
} from '@offscreen/usage/administration';
import {
  checkTarget,
  ENTER_CONTROL,
  refused,
  refuseTarget,
  succeeded,
  type AdminCaller,
  type AdminDependencies,
  type AdminRefusalCode,
  type AdminResult,
} from './authorization.js';
import { boundTransaction, writeAccessAudit } from './db/queries.js';
import { inStep, type ReportFailure } from './failures.js';
import {
  allowanceReceiptSchema,
  lowercaseUuidSchema,
  setAllowanceSchema,
  type AllowanceReceipt,
  type SetAllowance,
} from './schemas.js';

/*
 * Setting one account's lifetime limit in one mode. Before Usage is called, a refusal
 * means nothing was saved. Once Usage may have written, no answer may say that: anything
 * unexpected from then on is `outcome_unknown`.
 */

export type SetAllowanceCommand = SetAllowance &
  Readonly<{ targetUserId: string; commandId: string }>;

const ACTION = 'account.allowance.set';

/* What each Usage refusal means to the operator; Usage wrote nothing for any of them. */
const REFUSAL_FOR_REASON = new Map<string, AdminRefusalCode>([
  ['version_mismatch', 'allowance_revision_mismatch'],
  ['account_missing', 'allowance_unavailable'],
  ['invalid_input', 'invalid_request'],
  ['busy', 'unavailable'],
  ['transaction_failed', 'unavailable'],
]);

/* Setting a limit never retires one; a retirement has no receipt, so it is not believed. */
const RECEIPT_STATUS = {
  set: 'applied',
  existing: 'sameCommand',
  retired: undefined,
} as const;

/* Refusals a person can act on are not failures; these are. */
const FAILURE_REASONS = new Set(['busy', 'transaction_failed']);

/** Thrown inside Usage's transaction to roll the change back. */
class GrantExpired extends Error {}

/**
 * Everything before Usage is called: grants, input, the target's existence, the durable
 * audit row and a fresh session and grant check. Any refusal here saved nothing.
 */
async function admitChange(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  { targetUserId, commandId, ...change }: SetAllowanceCommand,
) {
  const { db, environment, access } = dependencies;
  const allowed = await checkTarget(dependencies, caller, ACTION, targetUserId);
  if (!allowed.ok) {
    return allowed;
  }
  const body = setAllowanceSchema.safeParse(change);
  if (!body.success || !lowercaseUuidSchema.safeParse(commandId).success) {
    return refused('invalid_request');
  }
  // Existence only: a write grant does not disclose the account's summary.
  if (
    !(await inStep('account-lookup', readUserSummaryForAdmin(db, targetUserId)))
  ) {
    return refuseTarget(dependencies, caller, ACTION, allowed.shell);
  }
  await writeAccessAudit(db, environment, [
    {
      actorUserId: caller.actorId,
      action: ACTION,
      outcome: 'mutation-authorized',
      coverage: 'subject',
      designationId: allowed.grant.designationId,
      subjectUserId: targetUserId,
      correlationId: commandId,
    },
  ]);
  const permissions = [ENTER_CONTROL, allowed.permission];
  const refusal = await access.whyNoLongerAllowed(caller, permissions);
  if (refusal) {
    return refused(refusal);
  }
  const input = { ...body.data, targetUserId, commandId };
  return {
    ok: true as const,
    input,
    permission: allowed.permission,
    permissions,
  };
}

type AdmittedChange = Extract<
  Awaited<ReturnType<typeof admitChange>>,
  { ok: true }
>;

/**
 * The exact account ID must be the target user's Usage account. Accounts are never
 * deleted or moved to another user, so this read stays true for the change.
 */
async function ownsAccount(
  { usageDb }: AdminDependencies,
  { input }: AdmittedChange,
): Promise<boolean> {
  const usage = await inStep(
    'account-lookup',
    readAccountUsage(usageDb, { userId: input.targetUserId, mode: input.mode }),
  );
  return usage.status === 'account' && usage.accountId === input.accountId;
}

/**
 * Usage's write, with the grants checked by the database clock before the change and
 * again right before commit; an expired grant rolls the change back.
 */
async function writeLimit(
  { usageDb, access }: AdminDependencies,
  caller: AdminCaller,
  { input, permission }: AdmittedChange,
) {
  const authorize = async (
    tx: Parameters<typeof access.currentAtDatabase>[0],
  ) => {
    if (!(await access.currentAtDatabase(tx, caller.actorId, permission))) {
      throw new GrantExpired();
    }
  };
  return financeTransaction(usageDb, async (tx, fin) => {
    await boundTransaction(tx);
    await authorize(tx);
    const result = await setLimit(tx, fin, {
      changeId: input.commandId,
      mode: input.mode,
      accountId: input.accountId,
      window: 'lifetime',
      amountMicrousd: BigInt(input.limitMicrousd),
      expectedVersion:
        input.expectedVersion === null ? null : Number(input.expectedVersion),
      operatorId: caller.actorId,
      reason: input.reason,
    });
    await authorize(tx);
    return result;
  });
}

type WriteResult = Awaited<ReturnType<typeof writeLimit>>;

/** What one Usage answer, from inside or around its transaction, means to the operator. */
function answerOf(
  answer: WriteResult | Extract<WriteResult, { status: 'committed' }>['value'],
): AdminResult<AllowanceReceipt> {
  switch (answer.status) {
    case 'committed':
      return answerOf(answer.value);
    case 'set':
    case 'existing':
    case 'retired': {
      const receipt = allowanceReceiptSchema.safeParse({
        status: RECEIPT_STATUS[answer.status],
        version: String(answer.version),
      });
      return receipt.success
        ? succeeded(receipt.data)
        : refused('outcome_unknown');
    }
    case 'denied':
      return refused(
        REFUSAL_FOR_REASON.get(answer.reason) ?? 'outcome_unknown',
      );
    case 'conflict':
      return refused('allowance_command_conflict');
    case 'commitUnknown':
      return refused('outcome_unknown');
  }
}

/** Usage's write and the receipt's release. Usage may have saved the change. */
async function applyChange(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  admitted: AdmittedChange,
  reportFailure: ReportFailure,
): Promise<AdminResult<AllowanceReceipt>> {
  let result: WriteResult;
  try {
    result = await writeLimit(dependencies, caller, admitted);
  } catch (error) {
    if (error instanceof GrantExpired) {
      // Rolled back before commit: nothing was saved.
      return refused('not_available');
    }
    reportFailure('allowance-write', error);
    result = { status: 'commitUnknown' };
  }
  if (result.status === 'commitUnknown') {
    reportFailure('allowance-write', { code: 'commit_unknown' });
  } else if (result.status === 'denied' && FAILURE_REASONS.has(result.reason)) {
    reportFailure('allowance-write', { code: result.reason });
  }
  const refusal = await dependencies.access.whyNoLongerAllowed(
    caller,
    admitted.permissions,
  );
  if (refusal === 'unauthenticated' || refusal === 'web_owner_changed') {
    return refused(refusal);
  }
  return refusal ? refused('outcome_unknown') : answerOf(result);
}

export async function setAllowance(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  command: SetAllowanceCommand,
  reportFailure: ReportFailure,
): Promise<AdminResult<AllowanceReceipt>> {
  const admitted = await admitChange(dependencies, caller, command);
  if (!admitted.ok) {
    return admitted;
  }
  // Still before Usage is called: a refusal or failure here saved nothing.
  if (!(await ownsAccount(dependencies, admitted))) {
    return refused('allowance_unavailable');
  }
  try {
    return await applyChange(dependencies, caller, admitted, reportFailure);
  } catch (error) {
    // Never the caller's "nothing was saved": the change may be in Usage's ledger.
    reportFailure('allowance-write', error);
    return refused('outcome_unknown');
  }
}
