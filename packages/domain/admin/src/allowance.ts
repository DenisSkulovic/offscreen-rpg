import { randomUUID } from 'node:crypto';
import { readAdminAccount } from '@offscreen/authn';
import type { SetAccountAllowanceResult } from '@offscreen/usage/administration';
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
import { writeAccessAudit } from './db/queries.js';
import { inStep, type ReportFailure } from './failures.js';
import {
  allowanceReceiptSchema,
  lowercaseUuidSchema,
  setAllowanceSchema,
  type AllowanceReceipt,
  type SetAllowance,
} from './schemas.js';

/*
 * Setting one account's sponsored lifetime allowance. Before Usage is called, a refusal
 * means nothing was saved. Once Usage may have written, no answer may say that: anything
 * unexpected from then on is `outcome_unknown`.
 */

export type SetAllowanceCommand = SetAllowance &
  Readonly<{ targetUserId: string; commandId: string }>;

const ACTION = 'account.allowance.set';

/* What each Usage refusal means to the operator. Any other reason: outcome unknown. */
const REFUSAL_FOR_REASON = new Map<string, AdminRefusalCode>([
  // The account cannot take an allowance as it stands.
  ['account_missing', 'allowance_unavailable'],
  ['account_ambiguous', 'allowance_unavailable'],
  ['account_mismatch', 'allowance_unavailable'],
  ['lane_binding_required', 'allowance_unavailable'],
  ['lane_missing', 'allowance_unavailable'],
  ['lane_ambiguous', 'allowance_unavailable'],
  ['lane_mismatch', 'allowance_unavailable'],
  ['allowance_rule_incompatible', 'allowance_unavailable'],
  ['rule_limit_reached', 'allowance_unavailable'],
  ['revision_exhausted', 'allowance_unavailable'],
  ['mandatory_rule_missing', 'allowance_unavailable'],
  ['rule_removed', 'allowance_unavailable'],
  ['selector_changed', 'allowance_unavailable'],
  ['window_changed', 'allowance_unavailable'],
  ['revision_mismatch', 'allowance_revision_mismatch'],
  ['invalid_input', 'invalid_request'],
  ['not_authorized', 'not_available'],
  // Both are rolled back by Usage before anything is saved.
  ['policy_integrity', 'unavailable'],
  ['transaction_failed', 'unavailable'],
]);

/* Refusals a person can act on are not failures; these are. */
const FAILURE_REASONS = new Set(['policy_integrity', 'transaction_failed']);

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
      return refused(
        REFUSAL_FOR_REASON.get(result.reason) ?? 'outcome_unknown',
      );
    case 'conflict':
      return refused('allowance_command_conflict');
    case 'commitUnknown':
    default:
      return refused('outcome_unknown');
  }
}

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
  if (!(await inStep('account-lookup', readAdminAccount(db, targetUserId)))) {
    return refuseTarget(dependencies, caller, ACTION, allowed.shell);
  }
  const auditId = randomUUID();
  await writeAccessAudit(db, environment, [
    {
      id: auditId,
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
  const input = { ...body.data, targetUserId, commandId, auditId };
  return { ok: true as const, input, permissions };
}

type AdmittedChange = Extract<
  Awaited<ReturnType<typeof admitChange>>,
  { ok: true }
>;

/** Usage's write and the receipt's release. Usage may have saved the change. */
async function applyChange(
  { accountAdministration, access }: AdminDependencies,
  caller: AdminCaller,
  { input, permissions }: AdmittedChange,
  reportFailure: ReportFailure,
): Promise<AdminResult<AllowanceReceipt>> {
  let result: SetAccountAllowanceResult;
  try {
    result = await accountAdministration.setAccountAllowance({
      ...input,
      actorId: caller.actorId,
    });
  } catch (error) {
    reportFailure('allowance-write', error);
    result = { status: 'commitUnknown' };
  }
  if (result.status === 'commitUnknown') {
    reportFailure('allowance-write', { code: 'commit_unknown' });
  } else if (result.status === 'denied' && FAILURE_REASONS.has(result.reason)) {
    reportFailure('allowance-write', { code: result.reason });
  }
  const refusal = await access.whyNoLongerAllowed(caller, permissions);
  if (refusal === 'unauthenticated' || refusal === 'web_owner_changed') {
    return refused(refusal);
  }
  return refusal ? refused('outcome_unknown') : toAllowanceResult(result);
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
  try {
    return await applyChange(dependencies, caller, admitted, reportFailure);
  } catch (error) {
    // Never the caller's "nothing was saved": the change may be in Usage's ledger.
    reportFailure('allowance-write', error);
    return refused('outcome_unknown');
  }
}
