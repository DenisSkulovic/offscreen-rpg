import { randomUUID } from 'node:crypto';
import { readUserSummaryForAdmin } from '@offscreen/authn';
import {
  type FreezeState,
  type LimitUsage,
  type Mode,
  type ScopeSpending,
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
  type Permission,
} from './authorization.js';
import { writeAccessAudit } from './db/queries.js';
import { inStep } from './failures.js';
import { disclosureOf } from './accounts.js';
import {
  accountUsageSchema,
  spendingPageSchema,
  type AccountUsage,
  type SpendingPage,
  type SpendingQuery,
  type UsageScope,
} from './schemas.js';

/* The staff reads of Usage's figures: both modes of an account, and later pages of spending. */

/** Where Usage's figures are read: its login and its services. */
type UsageSource = Pick<AdminDependencies, 'usageDb' | 'usage'>;

/** Scopes shown in one page of spending. */
const PAGE_SIZE = 50;

const scopeOf = ({
  source,
  provider,
  item,
}: Pick<ScopeSpending, 'source' | 'provider' | 'item'>) => ({
  source,
  provider,
  item,
});

const limitOf = (limit: LimitUsage) => ({
  payer: limit.accountId === null ? 'platform' : 'account',
  scope: scopeOf(limit.scope),
  window: limit.window,
  durationMinutes: limit.durationMinutes,
  limitMicrousd: limit.limitMicrousd.toString(),
  version: String(limit.version),
  periodStart: limit.periodStart,
  periodEnd: limit.periodEnd,
  countedMicrousd: limit.countedMicrousd.toString(),
  settledMicrousd: limit.settledMicrousd.toString(),
  heldMicrousd: limit.heldMicrousd.toString(),
  remainingMicrousd: limit.remainingMicrousd.toString(),
});

/**
 * One page of the account's spending by scope after `after`, or account_missing. Usage is
 * asked for one scope more than the page, so `next` is set only when another page exists.
 * Throws when Usage refuses.
 */
async function spendingPageOf(
  { usageDb, usage }: UsageSource,
  userId: string,
  mode: Mode,
  after: UsageScope | null,
) {
  const page = await usage.accountSpending.readAccountSpending(usageDb, {
    userId,
    mode,
    after,
    limit: PAGE_SIZE + 1,
  });
  if (page.status === 'denied') {
    throw new Error(`Usage refused the spending read: ${page.reason}`);
  }
  if (page.status === 'account_missing') {
    return page;
  }
  const shown = page.scopes.slice(0, PAGE_SIZE);
  const last = shown.at(-1);
  return {
    status: 'page' as const,
    scopes: shown.map((spent) => ({
      scope: scopeOf(spent),
      settledMicrousd: spent.settledMicrousd.toString(),
      heldMicrousd: spent.heldMicrousd.toString(),
    })),
    next: page.scopes.length > PAGE_SIZE && last ? scopeOf(last) : null,
  };
}

/** One mode of the user's Usage account, or missingAccount. Throws on any failure. */
async function readMode(source: UsageSource, userId: string, mode: Mode) {
  const usage = await source.usage.accountUsage.readAccountUsage(
    source.usageDb,
    { userId, mode },
  );
  const spending = await spendingPageOf(source, userId, mode, null);
  if (usage.status === 'account_missing' || spending.status !== 'page') {
    return undefined;
  }
  const { scopes, next } = spending;
  return {
    accountId: usage.accountId,
    freeze: usage.freeze,
    mode: {
      limits: usage.limits.map(limitOf),
      provisionalMicrousd: usage.provisionalMicrousd.toString(),
      spending: { scopes, next },
    },
  };
}

/** A freeze change in the wire's shape. */
export const freezeOf = (state: FreezeState | null) =>
  state && {
    ...state,
    version: String(state.version),
    changedAt: new Date(state.changedAt).toISOString(),
  };

/** Both modes of the user's Usage account, or missingAccount. Throws on any failure. */
async function readBothModes(
  source: UsageSource,
  userId: string,
  observedAt: string,
): Promise<unknown> {
  const scripted = await readMode(source, userId, 'scripted');
  const live = await readMode(source, userId, 'live');
  const platformFreeze = freezeOf(
    await source.usage.freezes.readPlatformFreeze(source.usageDb),
  );
  if (!scripted || !live) {
    return { status: 'missingAccount', platformFreeze, observedAt };
  }
  return {
    status: 'account',
    accountId: live.accountId,
    accountFreeze: freezeOf(live.freeze),
    platformFreeze,
    observedAt,
    modes: { scripted: scripted.mode, live: live.mode },
  };
}

/**
 * One read of Usage with the grants checked by the database clock before reading and again
 * before anything is released or audited.
 */
export async function readWhileGranted<T>(
  { usageDb, access }: AdminDependencies,
  caller: AdminCaller,
  permission: Permission,
  read: () => Promise<T>,
): Promise<AdminResult<T>> {
  const current = () =>
    inStep(
      'grant-check',
      access.currentAtDatabase(usageDb, caller.actorId, permission),
    );
  if (!(await current())) {
    return refused('not_available');
  }
  const value = await inStep('usage-read', read());
  return (await current()) ? succeeded(value) : refused('not_available');
}

/** What one disclosure reads, and the shape it must have before it is released. */
interface UsageRead<T> {
  schema: { parse(value: unknown): T };
  read: (observedAt: string) => Promise<unknown>;
}

/**
 * A disclosure from Usage: the read under a current grant, the audit row, then the session
 * and grants again. A failed read or an out-of-range
 * figure throws: the answer is `unavailable`, never partial totals.
 */
async function readFromUsage<T>(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  targetUserId: string,
  { schema, read }: UsageRead<T>,
): Promise<AdminResult<T>> {
  const { db, environment, access, now } = dependencies;
  const action = 'account.usage.read';
  const allowed = await checkTarget(dependencies, caller, action, targetUserId);
  if (!allowed.ok) {
    return allowed;
  }
  if (
    !(await inStep('account-lookup', readUserSummaryForAdmin(db, targetUserId)))
  ) {
    return refuseTarget(dependencies, caller, action, allowed.shell);
  }
  const figures = await readWhileGranted(
    dependencies,
    caller,
    allowed.permission,
    () => read(now().toISOString()),
  );
  if (!figures.ok) {
    return figures;
  }
  const response = schema.parse(figures.value);
  await writeAccessAudit(db, environment, [
    disclosureOf(allowed.grant, action, targetUserId, randomUUID()),
  ]);
  const refusal = await access.whyNoLongerAllowed(caller, [
    ENTER_CONTROL,
    allowed.permission,
  ]);
  return refusal ? refused(refusal) : succeeded(response);
}

export function readUsage(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  targetUserId: string,
): Promise<AdminResult<AccountUsage>> {
  return readFromUsage(dependencies, caller, targetUserId, {
    schema: accountUsageSchema,
    read: (observedAt) => readBothModes(dependencies, targetUserId, observedAt),
  });
}

/** A later page of one mode's spending, resumed after the previous page's `next`. */
export function readSpending(
  dependencies: AdminDependencies,
  caller: AdminCaller,
  targetUserId: string,
  { mode, after }: SpendingQuery,
): Promise<AdminResult<SpendingPage>> {
  return readFromUsage(dependencies, caller, targetUserId, {
    schema: spendingPageSchema,
    read: async (observedAt) => {
      const page = await spendingPageOf(
        dependencies,
        targetUserId,
        mode,
        after,
      );
      return page.status === 'page'
        ? { ...page, observedAt }
        : { status: 'missingAccount', observedAt };
    },
  });
}
