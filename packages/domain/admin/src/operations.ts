import { randomUUID } from 'node:crypto';
import { readAdminAccount, type AuthDatabase } from '@offscreen/authn';
import type {
  AccountAdministration,
  SetAccountAllowanceResult,
} from '@offscreen/usage/administration';
import {
  createAccessRules,
  ENTER_CONTROL,
  refused,
  succeeded,
  type AdminCaller,
  type AdminRefusalCode,
  type AdminResult,
} from './access.js';
import {
  checkTarget,
  listAccounts,
  readAccount,
  readUsage,
  refuseTarget,
  type AdminDependencies,
} from './accounts.js';
import { writeAccessAudit } from './audit.js';
import {
  allowanceReceiptSchema,
  lowercaseUuidSchema,
  setAllowanceSchema,
  type AdminGrant,
  type AdminMe,
  type AllowanceReceipt,
  type SetAllowance,
} from './schemas.js';

/** Further requests are refused at once; nothing waits in a queue. */
const MAX_ACTIVE_REQUESTS = 4;

export type SetAllowanceCommand = SetAllowance &
  Readonly<{ targetUserId: string; commandId: string }>;

/* Usage refusals that mean "this account cannot take an allowance as it stands". */
const ALLOWANCE_UNAVAILABLE_REASONS = new Set([
  'account_missing',
  'account_ambiguous',
  'account_mismatch',
  'lane_missing',
  'lane_ambiguous',
  'allowance_rule_incompatible',
  'rule_limit_reached',
  'revision_exhausted',
  'mandatory_rule_missing',
  'rule_removed',
  'selector_changed',
  'window_changed',
]);

function refusalForReason(reason: string): AdminRefusalCode {
  if (ALLOWANCE_UNAVAILABLE_REASONS.has(reason)) return 'allowance_unavailable';
  if (reason === 'revision_mismatch') return 'allowance_revision_mismatch';
  if (reason === 'invalid_input') return 'invalid_request';
  if (reason === 'not_authorized') return 'not_available';
  // Both are rolled back by Usage before anything is saved.
  if (reason === 'policy_integrity' || reason === 'transaction_failed') {
    return 'unavailable';
  }
  return 'outcome_unknown';
}

function toAllowanceResult(
  result: SetAccountAllowanceResult,
): AdminResult<AllowanceReceipt> {
  switch (result.status) {
    case 'applied':
    case 'sameCommand': {
      const receipt = allowanceReceiptSchema.safeParse(result);
      return receipt.success
        ? succeeded(receipt.data)
        : refused('outcome_unknown');
    }
    case 'denied':
      return refused(refusalForReason(result.reason));
    case 'conflict':
      return refused('allowance_command_conflict');
    default:
      return refused('outcome_unknown');
  }
}

async function setAllowance(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  { targetUserId, commandId, ...change }: SetAllowanceCommand,
): Promise<AdminResult<AllowanceReceipt>> {
  const { db, accountAdministration, environment, access } = dependencies;
  const action = 'account.allowance.set';
  const allowed = await checkTarget(dependencies, caller, action, targetUserId);
  if (!allowed.ok) return allowed;
  const body = setAllowanceSchema.safeParse(change);
  if (!body.success || !lowercaseUuidSchema.safeParse(commandId).success) {
    return refused('invalid_request');
  }
  // Existence only: a write grant does not disclose the account's summary.
  if (!(await readAdminAccount(db, targetUserId))) {
    return refuseTarget(dependencies, caller, action, allowed.shell);
  }

  const auditId = randomUUID();
  await writeAccessAudit(db, environment, [
    {
      id: auditId,
      actorUserId: caller.actorId,
      action,
      outcome: 'mutation-authorized',
      coverage: 'subject',
      designationId: allowed.grant.designationId,
      subjectUserId: targetUserId,
      correlationId: commandId,
    },
  ]);
  const permissions = [ENTER_CONTROL, allowed.permission];
  const refusalBefore = await access.whyNoLongerAllowed(caller, permissions);
  if (refusalBefore) return refused(refusalBefore);

  // From here on the change may be saved, so nothing may say that it was not.
  let result: SetAccountAllowanceResult;
  try {
    result = await accountAdministration.setAccountAllowance({
      ...body.data,
      actorId: caller.actorId,
      targetUserId,
      commandId,
      auditId,
    });
  } catch {
    result = { status: 'commitUnknown' };
  }
  const refusalAfter = await access.whyNoLongerAllowed(caller, permissions);
  if (
    refusalAfter === 'unauthenticated' ||
    refusalAfter === 'web_owner_changed'
  ) {
    return refused(refusalAfter);
  }
  if (refusalAfter) return refused('outcome_unknown');
  return toAllowanceResult(result);
}

/**
 * Everything the API may ask of local administration. Grants are fixed for the
 * life of the process. Expected refusals are returned, not thrown.
 */
export function createAdminOperations({
  db,
  accountAdministration,
  environment,
  grants,
  now = () => new Date(),
}: {
  db: AuthDatabase;
  accountAdministration: AccountAdministration;
  environment: string;
  grants: readonly AdminGrant[];
  now?: () => Date;
}) {
  const access = createAccessRules(environment, grants, now);
  const dependencies: AdminDependencies = {
    db,
    accountAdministration,
    environment,
    access,
    now,
  };

  const active = new Set<Promise<unknown>>();
  let stopped = false;

  function admit<T>(
    work: () => Promise<AdminResult<T>>,
  ): Promise<AdminResult<T>> {
    if (stopped || active.size >= MAX_ACTIVE_REQUESTS) {
      return Promise.resolve(refused('unavailable'));
    }
    // A failure that reaches here happened before any change was attempted.
    const running: Promise<AdminResult<T>> = work()
      .catch(() => refused('unavailable'))
      .finally(() => active.delete(running));
    active.add(running);
    return running;
  }

  return Object.freeze({
    /** The caller's own actions; says nothing about any account. */
    me: (caller: AdminCaller) =>
      admit<AdminMe>(async () => {
        if (!access.findGrant(caller.actorId, ENTER_CONTROL)) {
          return refused('forbidden');
        }
        const refusal = await access.whyNoLongerAllowed(caller, [
          ENTER_CONTROL,
        ]);
        if (refusal) return refused(refusal);
        const actions = access
          .unexpiredGrantsOf(caller.actorId)
          .map((grant) => grant.action);
        return succeeded({ environment, actions: [...new Set(actions)] });
      }),
    listAccounts: (caller: AdminCaller) =>
      admit(() => listAccounts(dependencies, caller)),
    readAccount: (caller: AdminCaller, targetUserId: string) =>
      admit(() => readAccount(dependencies, caller, targetUserId)),
    readUsage: (caller: AdminCaller, targetUserId: string) =>
      admit(() => readUsage(dependencies, caller, targetUserId)),
    setAllowance: (caller: AdminCaller, command: SetAllowanceCommand) =>
      admit(() => setAllowance(dependencies, caller, command)),
    /** For shutdown: refuse new requests, then await `settled()`. */
    stopAdmission(): void {
      stopped = true;
    },
    async settled(): Promise<void> {
      await Promise.allSettled([...active]);
    },
  });
}

export type AdminOperations = ReturnType<typeof createAdminOperations>;
