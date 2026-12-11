import { randomUUID } from 'node:crypto';
import { readAdminAccount, readAdminAccounts } from '@offscreen/authn';
import {
  readAccountUsage,
  type AccountUsage as UsageOfMode,
  type LimitUsage,
} from '@offscreen/usage/administration';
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

const limitOf = (limit: LimitUsage) => ({
  scope: limit.accountId === null ? 'platform' : 'account',
  window: limit.window,
  limitMicrousd: limit.limitMicrousd.toString(),
  version: String(limit.version),
  countedMicrousd: limit.countedMicrousd.toString(),
  settledMicrousd: limit.settledMicrousd.toString(),
  heldMicrousd: limit.heldMicrousd.toString(),
  remainingMicrousd: limit.remainingMicrousd.toString(),
});

const modeOf = (usage: Extract<UsageOfMode, { status: 'account' }>) => ({
  limits: usage.limits.map(limitOf),
  settledBySource: Object.fromEntries(
    Object.entries(usage.settledBySource).map(([source, micro]) => [
      source,
      micro.toString(),
    ]),
  ),
});

/** Both modes of the user's Usage account, or missingAccount. Throws on any failure. */
async function readBothModes(
  usageDb: AdminDependencies['usageDb'],
  userId: string,
  observedAt: string,
): Promise<unknown> {
  const scripted = await readAccountUsage(usageDb, {
    userId,
    mode: 'scripted',
  });
  const live = await readAccountUsage(usageDb, { userId, mode: 'live' });
  if (
    scripted.status === 'account_missing' ||
    live.status === 'account_missing'
  ) {
    return { status: 'missingAccount', observedAt };
  }
  return {
    status: 'account',
    accountId: live.accountId,
    enabled: live.enabled,
    observedAt,
    modes: { scripted: modeOf(scripted), live: modeOf(live) },
  };
}

export async function readUsage(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  targetUserId: string,
): Promise<AdminResult<AccountUsage>> {
  const { db, usageDb, environment, access, now } = dependencies;
  const action = 'account.usage.read';
  const allowed = await checkTarget(dependencies, caller, action, targetUserId);
  if (!allowed.ok) {
    return allowed;
  }
  if (!(await inStep('account-lookup', readAdminAccount(db, targetUserId)))) {
    return refuseTarget(dependencies, caller, action, allowed.shell);
  }
  // The grants by the database clock, before reading and again before releasing.
  const current = () =>
    access.currentAtDatabase(usageDb, caller.actorId, allowed.permission);
  if (!(await inStep('grant-check', current()))) {
    return refused('not_available');
  }
  // A failed read or an out-of-range figure throws: the answer is `unavailable`,
  // never partial totals.
  const response = accountUsageSchema.parse(
    await inStep(
      'usage-read',
      readBothModes(usageDb, targetUserId, now().toISOString()),
    ),
  );
  if (!(await inStep('grant-check', current()))) {
    return refused('not_available');
  }
  await writeAccessAudit(db, environment, [
    disclosureOf(allowed.grant, action, targetUserId, randomUUID()),
  ]);
  const refusal = await access.whyNoLongerAllowed(caller, [
    ENTER_CONTROL,
    allowed.permission,
  ]);
  return refusal ? refused(refusal) : succeeded(response);
}
