import { randomUUID } from 'node:crypto';
import {
  listUsageAccounts as listAccountsOfUsage,
  readAccountUsage,
  readPlatformFreeze as readFreezeOfPlatform,
  setFreeze as setUsageFreeze,
} from '@offscreen/usage/administration';
import {
  ENTER_CONTROL,
  refused,
  succeeded,
  type AdminCaller,
  type AdminDependencies,
  type AdminRefusalCode,
  type AdminResult,
  type Permission,
} from './authorization.js';
import { runChange } from './change.js';
import { writeAccessAudit } from './db/queries.js';
import { inStep, type ReportFailure } from './failures.js';
import {
  lowercaseUuidSchema,
  platformFreezeSchema,
  setFreezeSchema,
  setPlatformFreezeSchema,
  usageAccountsQuerySchema,
  usageAccountsSchema,
  type FreezeReceipt,
  type PlatformFreeze,
  type SetFreeze,
  type SetPlatformFreeze,
  type UsageAccounts,
  type UsageAccountsQuery,
} from './schemas.js';
import { freezeOf } from './usage-reads.js';

/* The operator's freeze of one account or the platform, and the list of Usage's accounts. */

export type SetFreezeCommand = SetFreeze &
  Readonly<{ targetUserId: string; commandId: string }>;
export type SetPlatformFreezeCommand = SetPlatformFreeze &
  Readonly<{ commandId: string }>;

/** Accounts shown in one page of the list. */
const PAGE_SIZE = 50;

const REFUSALS = new Map<string, AdminRefusalCode>([
  ['version_mismatch', 'freeze_revision_mismatch'],
  ['account_missing', 'not_available'],
  ['invalid_input', 'invalid_request'],
  ['busy', 'unavailable'],
  ['transaction_failed', 'unavailable'],
]);

function change(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  input: {
    readonly target: { userId: string; accountId: string } | null;
    readonly commandId: string;
    readonly body: SetPlatformFreeze;
  },
  reportFailure: ReportFailure,
): Promise<AdminResult<FreezeReceipt>> {
  const { target, commandId, body } = input;
  return runChange(
    dependencies,
    caller,
    {
      targetUserId: target?.userId ?? null,
      action: target ? 'account.allowance.set' : 'platform.freeze.set',
      commandId,
      step: 'freeze-write',
      refusals: REFUSALS,
      conflictCode: 'freeze_command_conflict',
      precheck: async () => {
        if (!target) {
          return undefined;
        }
        const usage = await inStep(
          'account-lookup',
          readAccountUsage(dependencies.usageDb, {
            userId: target.userId,
            mode: 'live',
          }),
        );
        return usage.status === 'account' &&
          usage.accountId === target.accountId
          ? undefined
          : 'not_available';
      },
      write: (tx, fin) =>
        setUsageFreeze(tx, fin, {
          changeId: commandId,
          accountId: target?.accountId ?? null,
          frozen: body.frozen,
          expectedVersion:
            body.expectedVersion === null ? null : Number(body.expectedVersion),
          operatorId: caller.actorId,
          reason: body.reason,
        }),
    },
    reportFailure,
  );
}

export function setFreeze(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  { targetUserId, commandId, ...command }: SetFreezeCommand,
  reportFailure: ReportFailure,
): Promise<AdminResult<FreezeReceipt>> {
  const parsed = setFreezeSchema.safeParse(command);
  if (!parsed.success || !lowercaseUuidSchema.safeParse(commandId).success) {
    return Promise.resolve(refused('invalid_request'));
  }
  const { accountId, ...body } = parsed.data;
  const target = { userId: targetUserId, accountId };
  return change(
    dependencies,
    caller,
    { target, commandId, body },
    reportFailure,
  );
}

export function setPlatformFreeze(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  { commandId, ...command }: SetPlatformFreezeCommand,
  reportFailure: ReportFailure,
): Promise<AdminResult<FreezeReceipt>> {
  const parsed = setPlatformFreezeSchema.safeParse(command);
  if (!parsed.success || !lowercaseUuidSchema.safeParse(commandId).success) {
    return Promise.resolve(refused('invalid_request'));
  }
  const input = { target: null, commandId, body: parsed.data };
  return change(dependencies, caller, input, reportFailure);
}

/** The control shell and one grant with no target, or the refusal. */
function held(
  { access }: AdminDependencies,
  caller: AdminCaller,
  action: Permission['action'],
) {
  if (!access.findGrant(caller.actorId, ENTER_CONTROL)) {
    return refused('forbidden');
  }
  const permission: Permission = { action, resourceUserId: null };
  const grant = access.findGrant(caller.actorId, permission);
  return grant
    ? { ok: true as const, grant, permission }
    : refused('not_available');
}

export async function readPlatformFreeze(
  dependencies: AdminDependencies,
  caller: AdminCaller,
): Promise<AdminResult<PlatformFreeze>> {
  const allowed = held(dependencies, caller, 'platform.freeze.set');
  if (!allowed.ok) {
    return allowed;
  }
  const { usageDb, access, now } = dependencies;
  const state = await inStep('usage-read', readFreezeOfPlatform(usageDb));
  const response = platformFreezeSchema.parse({
    freeze: freezeOf(state),
    observedAt: now().toISOString(),
  });
  const refusal = await access.whyNoLongerAllowed(caller, [
    ENTER_CONTROL,
    allowed.permission,
  ]);
  return refusal ? refused(refusal) : succeeded(response);
}

/** Usage's own account records only: no name, email or other identity is read. */
export async function listUsageAccounts(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  query: UsageAccountsQuery,
): Promise<AdminResult<UsageAccounts>> {
  const allowed = held(dependencies, caller, 'account.usage.read');
  if (!allowed.ok) {
    return allowed;
  }
  const parsed = usageAccountsQuerySchema.safeParse(query);
  if (!parsed.success) {
    return refused('invalid_request');
  }
  const { db, usageDb, environment, access, now } = dependencies;
  const rows = await inStep(
    'usage-read',
    listAccountsOfUsage(usageDb, {
      after: parsed.data.after ?? null,
      limit: PAGE_SIZE + 1,
    }),
  );
  const shown = rows.slice(0, PAGE_SIZE);
  const response = usageAccountsSchema.parse({
    accounts: shown.map((account) => ({
      userId: account.userId,
      createdAt: new Date(account.createdAt).toISOString(),
      frozen: account.frozen,
      modes: {
        scripted: totalsOf(account.modes.scripted),
        live: totalsOf(account.modes.live),
      },
    })),
    next: rows.length > PAGE_SIZE ? (shown.at(-1)?.userId ?? null) : null,
    observedAt: now().toISOString(),
  });
  const correlationId = randomUUID();
  const row = {
    actorUserId: caller.actorId,
    action: 'account.usage.read' as const,
    outcome: 'disclosure-authorized' as const,
    designationId: allowed.grant.designationId,
    correlationId,
  };
  await writeAccessAudit(
    db,
    environment,
    response.accounts.length > 0
      ? response.accounts.map(({ userId }) => ({
          ...row,
          coverage: 'subject' as const,
          subjectUserId: userId,
        }))
      : [{ ...row, coverage: 'empty-list' as const, subjectUserId: null }],
  );
  const refusal = await access.whyNoLongerAllowed(caller, [
    ENTER_CONTROL,
    allowed.permission,
  ]);
  return refusal ? refused(refusal) : succeeded(response);
}

const totalsOf = (totals: {
  allowanceMicrousd: bigint | null;
  spentMicrousd: bigint;
}) => ({
  allowanceMicrousd: totals.allowanceMicrousd?.toString() ?? null,
  spentMicrousd: totals.spentMicrousd.toString(),
});
