import { randomUUID } from 'node:crypto';
import { readAdminAccount, readAdminAccounts } from '@offscreen/authn';
import {
  checkTarget,
  ENTER_CONTROL,
  refused,
  refuseTarget,
  succeeded,
  type AdminCaller,
  type AdminDependencies,
  type AdminResult,
} from './authorization.js';
import { writeAccessAudit, type AuditEntry } from './db/queries.js';
import { inStep } from './failures.js';
import {
  accountUsageSchema,
  adminAccountSchema,
  adminAccountsSchema,
  type AccountUsage,
  type AdminAccount,
  type AdminAccounts,
  type AdminGrant,
} from './schemas.js';

/*
 * The staff reads. Each one checks the grant, reads, waits for the audit row to be
 * saved, then checks the session and grants again before returning anything.
 */

/** The grant is the caller's own: grants are only ever looked up by actor. */
const disclosureOf = (
  grant: AdminGrant,
  action: 'account.summary.read' | 'account.usage.read',
  subjectUserId: string,
  correlationId: string,
): AuditEntry => ({
  actorUserId: grant.actorUserId,
  action,
  outcome: 'disclosure-authorized',
  coverage: 'subject',
  designationId: grant.designationId,
  subjectUserId,
  correlationId,
});

export async function listAccounts(
  dependencies: AdminDependencies,
  caller: AdminCaller,
): Promise<AdminResult<AdminAccounts>> {
  const { db, environment, access, now } = dependencies;
  const shell = access.findGrant(caller.actorId, ENTER_CONTROL);
  if (!shell) {
    return refused('forbidden');
  }
  const summaryGrants = new Map(
    access
      .unexpiredGrantsOf(caller.actorId)
      .filter((grant) => grant.action === 'account.summary.read')
      .map((grant) => [grant.resourceUserId, grant]),
  );
  const accounts = await inStep(
    'account-lookup',
    readAdminAccounts(
      db,
      [...summaryGrants.keys()].filter((userId) => userId !== null),
    ),
  );
  const response = adminAccountsSchema.parse({
    accounts,
    observedAt: now().toISOString(),
  });

  const correlationId = randomUUID();
  const disclosed = response.accounts.map(({ userId }) => {
    const grant = summaryGrants.get(userId);
    if (!grant) {
      throw new Error('AuthN returned a user that was not asked for');
    }
    return disclosureOf(grant, 'account.summary.read', userId, correlationId);
  });
  const emptyList: AuditEntry = {
    actorUserId: caller.actorId,
    action: 'account.summary.read',
    outcome: 'disclosure-authorized',
    coverage: 'empty-list',
    designationId: shell.designationId,
    subjectUserId: null,
    correlationId,
  };
  await writeAccessAudit(
    db,
    environment,
    disclosed.length > 0 ? disclosed : [emptyList],
  );

  const refusal = await access.whyNoLongerAllowed(caller, [
    ENTER_CONTROL,
    ...response.accounts.map(({ userId }) => ({
      action: 'account.summary.read' as const,
      resourceUserId: userId,
    })),
  ]);
  return refusal ? refused(refusal) : succeeded(response);
}

export async function readAccount(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  targetUserId: string,
): Promise<AdminResult<AdminAccount>> {
  const { db, environment, access, now } = dependencies;
  const action = 'account.summary.read';
  const allowed = await checkTarget(dependencies, caller, action, targetUserId);
  if (!allowed.ok) {
    return allowed;
  }
  const account = await inStep(
    'account-lookup',
    readAdminAccount(db, targetUserId),
  );
  if (!account) {
    return refuseTarget(dependencies, caller, action, allowed.shell);
  }
  const response = adminAccountSchema.parse({
    ...account,
    observedAt: now().toISOString(),
  });
  await writeAccessAudit(db, environment, [
    disclosureOf(allowed.grant, action, targetUserId, randomUUID()),
  ]);
  const refusal = await access.whyNoLongerAllowed(caller, [
    ENTER_CONTROL,
    allowed.permission,
  ]);
  return refusal ? refused(refusal) : succeeded(response);
}

export async function readUsage(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  targetUserId: string,
): Promise<AdminResult<AccountUsage>> {
  const { db, accountAdministration, environment, access } = dependencies;
  const action = 'account.usage.read';
  const allowed = await checkTarget(dependencies, caller, action, targetUserId);
  if (!allowed.ok) {
    return allowed;
  }
  if (!(await inStep('account-lookup', readAdminAccount(db, targetUserId)))) {
    return refuseTarget(dependencies, caller, action, allowed.shell);
  }
  const usage = await accountAdministration.readAccountUsage({
    actorId: caller.actorId,
    targetUserId,
  });
  if (usage.status === 'unavailable') {
    return refused('unavailable');
  }
  // Usage checks the grants itself, against the database clock.
  if (usage.status === 'denied') {
    return refused('not_available');
  }
  const response = accountUsageSchema.parse(usage);
  await writeAccessAudit(db, environment, [
    disclosureOf(allowed.grant, action, targetUserId, randomUUID()),
  ]);
  const refusal = await access.whyNoLongerAllowed(caller, [
    ENTER_CONTROL,
    allowed.permission,
  ]);
  return refusal ? refused(refusal) : succeeded(response);
}
