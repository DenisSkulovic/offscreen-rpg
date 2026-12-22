import {
  financeTransaction,
  readAccountUsage,
  type FinanceLock,
  type FinanceResult,
} from '@offscreen/usage/administration';
import {
  checkTarget,
  checkUntargeted,
  ENTER_CONTROL,
  refused,
  refuseTarget,
  succeeded,
  type AdminCaller,
  type AdminDependencies,
  type AdminRefusalCode,
  type AdminResult,
  type Permission,
} from './authorization.js';
import { boundTransaction, writeAccessAudit } from './db/queries.js';
import { inStep, type ReportFailure } from './failures.js';
import { readUserSummaryForAdmin } from '@offscreen/authn';
import type { AdminAction } from './schemas.js';

/*
 * One operator change to Usage. Before Usage is called, a refusal means nothing was saved.
 * Once Usage may have written, no answer may say that: anything unexpected from then on is
 * `outcome_unknown`.
 */

type Tx = Parameters<Parameters<typeof financeTransaction>[1]>[0];

/** What Usage's change functions answer. */
export type UsageAnswer =
  | {
      readonly status: 'set' | 'existing' | 'retired';
      readonly version: number;
    }
  | { readonly status: 'denied'; readonly reason: string }
  | { readonly status: 'conflict' };

type Written = FinanceResult<UsageAnswer>;

interface Receipt {
  readonly status: 'applied' | 'sameCommand';
  readonly version: string;
}

export interface UsageChange {
  /** The user whose account changes, or none for the platform. */
  readonly targetUserId: string | null;
  /** The account the command names; none for the platform or a user who has none yet. */
  readonly accountId: string | null;
  readonly action: Exclude<AdminAction, 'control.enter'>;
  readonly commandId: string;
  /** The failing step's name in the log. */
  readonly step: string;
  /** What each Usage refusal means to the operator; Usage wrote nothing for any of them. */
  readonly refusals: ReadonlyMap<string, AdminRefusalCode>;
  readonly conflictCode: AdminRefusalCode;
  readonly write: (tx: Tx, fin: FinanceLock) => Promise<UsageAnswer>;
}

/* Refusals a person can act on are not failures; these are. */
const FAILURE_REASONS = new Set(['busy', 'transaction_failed']);

/** Thrown inside Usage's transaction to roll the change back. */
class GrantExpired extends Error {}
class Rejected extends Error {
  constructor(readonly answer: UsageAnswer) {
    super('the change was rejected');
  }
}

/** The grant for the change, and for an account the target's existence. */
async function permit(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  { targetUserId, action }: UsageChange,
) {
  const { db } = dependencies;
  if (targetUserId === null) {
    return checkUntargeted(dependencies, caller, action);
  }
  const allowed = await checkTarget(dependencies, caller, action, targetUserId);
  if (!allowed.ok) {
    return allowed;
  }
  // Existence only: a write grant does not disclose the account's summary.
  if (
    !(await inStep('account-lookup', readUserSummaryForAdmin(db, targetUserId)))
  ) {
    return refuseTarget(dependencies, caller, action, allowed.shell);
  }
  return allowed;
}

/** The grants, the durable audit row and a fresh session and grant check. */
async function admitChange(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  change: UsageChange,
) {
  const { db, environment, access } = dependencies;
  const allowed = await permit(dependencies, caller, change);
  if (!allowed.ok) {
    return allowed;
  }
  await writeAccessAudit(db, environment, [
    {
      actorUserId: caller.actorId,
      action: change.action,
      outcome: 'mutation-authorized',
      coverage: change.targetUserId === null ? 'platform' : 'subject',
      designationId: allowed.grant.designationId,
      subjectUserId: change.targetUserId,
      correlationId: change.commandId,
    },
  ]);
  const permissions = [ENTER_CONTROL, allowed.permission];
  const refusal = await access.whyNoLongerAllowed(caller, permissions);
  return refusal
    ? refused(refusal)
    : { ok: true as const, permission: allowed.permission, permissions };
}

/**
 * Usage's write, with the grants checked by the database clock before the change and again
 * right before commit. An expired grant, and any answer that saved nothing, rolls back.
 */
async function write(
  { usageDb, access }: AdminDependencies,
  caller: AdminCaller,
  change: UsageChange,
  permission: Permission,
): Promise<Written> {
  const authorize = async (tx: Tx) => {
    if (!(await access.currentAtDatabase(tx, caller.actorId, permission))) {
      throw new GrantExpired();
    }
  };
  try {
    return await financeTransaction(usageDb, async (tx, fin) => {
      await boundTransaction(tx);
      await authorize(tx);
      const answer = await change.write(tx, fin);
      await authorize(tx);
      if (answer.status !== 'set' && answer.status !== 'existing') {
        throw new Rejected(answer);
      }
      return answer;
    });
  } catch (error) {
    if (error instanceof Rejected) {
      return { status: 'committed', value: error.answer };
    }
    throw error;
  }
}

/* Setting never retires; a retirement has no receipt, so it is not believed. */
const RECEIPT_STATUS = {
  set: 'applied',
  existing: 'sameCommand',
  retired: undefined,
} as const;

/** What one Usage answer, from inside or around its transaction, means to the operator. */
function answerOf(
  change: UsageChange,
  answer: Written | UsageAnswer,
): AdminResult<Receipt> {
  switch (answer.status) {
    case 'committed':
      return answerOf(change, answer.value);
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

/** A named account must be the target user's own: accounts are never deleted or moved. */
async function namesTheirAccount(
  { usageDb }: AdminDependencies,
  { targetUserId, accountId }: UsageChange,
): Promise<boolean> {
  if (targetUserId === null || accountId === null) {
    return true;
  }
  const usage = await inStep(
    'account-lookup',
    readAccountUsage(usageDb, { userId: targetUserId, mode: 'live' }),
  );
  return usage.status === 'account' && usage.accountId === accountId;
}

/** One change being made: who asks for what, over which dependencies. */
interface ChangeRun {
  readonly dependencies: AdminDependencies;
  readonly caller: AdminCaller;
  readonly change: UsageChange;
  readonly reportFailure: ReportFailure;
}

/** Usage's write and the receipt's release. Usage may have saved the change. */
async function apply(
  { dependencies, caller, change, reportFailure }: ChangeRun,
  admitted: { permission: Permission; permissions: readonly Permission[] },
): Promise<AdminResult<Receipt>> {
  let result: Written;
  try {
    result = await write(dependencies, caller, change, admitted.permission);
  } catch (error) {
    if (error instanceof GrantExpired) {
      // Rolled back before commit: nothing was saved.
      return refused('not_available');
    }
    reportFailure(change.step, error);
    result = { status: 'commitUnknown' };
  }
  if (result.status === 'commitUnknown') {
    reportFailure(change.step, { code: 'commit_unknown' });
  } else if (result.status === 'denied' && FAILURE_REASONS.has(result.reason)) {
    reportFailure(change.step, { code: result.reason });
  }
  const refusal = await dependencies.access.whyNoLongerAllowed(
    caller,
    admitted.permissions,
  );
  if (refusal === 'unauthenticated' || refusal === 'web_owner_changed') {
    return refused(refusal);
  }
  return refusal ? refused('outcome_unknown') : answerOf(change, result);
}

export async function runChange(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  change: UsageChange,
  reportFailure: ReportFailure,
): Promise<AdminResult<Receipt>> {
  const admitted = await admitChange(dependencies, caller, change);
  if (!admitted.ok) {
    return admitted;
  }
  // Still before Usage is called: a refusal or failure here saved nothing.
  if (!(await namesTheirAccount(dependencies, change))) {
    return answerOf(change, { status: 'denied', reason: 'account_missing' });
  }
  try {
    const run = { dependencies, caller, change, reportFailure };
    return await apply(run, admitted);
  } catch (error) {
    // Never the caller's "nothing was saved": the change may be in Usage's ledger.
    reportFailure(change.step, error);
    return refused('outcome_unknown');
  }
}
