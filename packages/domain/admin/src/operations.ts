import type { Db } from '@offscreen/db';
import { createAdministrationServices } from '@offscreen/usage/administration';
import { listAccounts, readAccount } from './accounts.js';
import { setAllowance, type SetAllowanceCommand } from './allowance.js';
import {
  listUsageAccounts,
  readPlatformFreeze,
  setFreeze,
  setPlatformFreeze,
  type SetFreezeCommand,
  type SetPlatformFreezeCommand,
} from './freeze.js';
import {
  createAccessRules,
  ENTER_CONTROL,
  refused,
  succeeded,
  type AdminCaller,
  type AdminDependencies,
  type AdminResult,
} from './authorization.js';
import { readSpending, readUsage } from './usage-reads.js';
import { nonThrowing, reportThrown, type ReportFailure } from './failures.js';
import type {
  AdminGrant,
  AdminMe,
  SpendingQuery,
  UsageAccountsQuery,
} from './schemas.js';

/** Further requests are refused at once; nothing waits in a queue. */
const MAX_ACTIVE_REQUESTS = 4;

/** The caller's own actions; says nothing about any account. */
async function me(
  { access, environment }: AdminDependencies,
  caller: AdminCaller,
): Promise<AdminResult<AdminMe>> {
  if (!access.findGrant(caller.actorId, ENTER_CONTROL)) {
    return refused('forbidden');
  }
  const refusal = await access.whyNoLongerAllowed(caller, [ENTER_CONTROL]);
  if (refusal) {
    return refused(refusal);
  }
  const actions = access
    .unexpiredGrantsOf(caller.actorId)
    .map((grant) => grant.action);
  return succeeded({ environment, actions: [...new Set(actions)] });
}

/**
 * At most four requests at once; the rest are refused, never queued. Only failures
 * before any change was attempted reach the catch: `setAllowance` answers its own once
 * Usage may have written.
 */
function boundedAdmission(reportFailure: ReportFailure) {
  const active = new Set<Promise<unknown>>();
  let stopped = false;
  const admit = <T>(
    operation: string,
    work: () => Promise<AdminResult<T>>,
  ): Promise<AdminResult<T>> => {
    if (stopped || active.size >= MAX_ACTIVE_REQUESTS) {
      return Promise.resolve(refused('unavailable'));
    }
    const running: Promise<AdminResult<T>> = work()
      .catch((error: unknown) => {
        reportThrown(reportFailure, operation, error);
        return refused('unavailable');
      })
      .finally(() => active.delete(running));
    active.add(running);
    return running;
  };
  return {
    admit,
    /** For shutdown: refuse new requests, then await `settled()`. */
    stopAdmission: () => {
      stopped = true;
    },
    settled: async () => {
      await Promise.allSettled([...active]);
    },
  };
}

/** The freeze of one account or the platform, and the list of Usage's accounts. */
function freezeOperations(
  dependencies: AdminDependencies,
  admit: ReturnType<typeof boundedAdmission>['admit'],
  reportFailure: ReportFailure,
) {
  return {
    listUsageAccounts: (caller: AdminCaller, query: UsageAccountsQuery) =>
      admit('list-usage-accounts', () =>
        listUsageAccounts(dependencies, caller, query),
      ),
    readPlatformFreeze: (caller: AdminCaller) =>
      admit('read-freeze', () => readPlatformFreeze(dependencies, caller)),
    setFreeze: (caller: AdminCaller, command: SetFreezeCommand) =>
      admit('set-freeze', () =>
        setFreeze(dependencies, caller, command, reportFailure),
      ),
    setPlatformFreeze: (
      caller: AdminCaller,
      command: SetPlatformFreezeCommand,
    ) =>
      admit('set-platform-freeze', () =>
        setPlatformFreeze(dependencies, caller, command, reportFailure),
      ),
  };
}

/**
 * Everything the API may ask of local administration. Grants are fixed for the
 * life of the process. Expected refusals are returned, not thrown.
 */
export function createAdminOperations({
  db,
  usageDb,
  environment,
  grants,
  now = () => new Date(),
  reportFailure: report = () => {
    void 0;
  },
}: {
  db: Db;
  /** The `game_admin_allowance` login. */
  usageDb: Db;
  environment: string;
  grants: readonly AdminGrant[];
  now?: () => Date;
  reportFailure?: ReportFailure;
}) {
  const reportFailure = nonThrowing(report);
  const dependencies: AdminDependencies = {
    db,
    usageDb,
    usage: createAdministrationServices(),
    environment,
    access: createAccessRules(environment, grants, now, reportFailure),
    now,
  };
  const { admit, stopAdmission, settled } = boundedAdmission(reportFailure);

  return Object.freeze({
    me: (caller: AdminCaller) => admit('me', () => me(dependencies, caller)),
    listAccounts: (caller: AdminCaller) =>
      admit('list-accounts', () => listAccounts(dependencies, caller)),
    readAccount: (caller: AdminCaller, targetUserId: string) =>
      admit('read-account', () =>
        readAccount(dependencies, caller, targetUserId),
      ),
    readUsage: (caller: AdminCaller, targetUserId: string) =>
      admit('read-usage', () => readUsage(dependencies, caller, targetUserId)),
    readSpending: (
      caller: AdminCaller,
      targetUserId: string,
      query: SpendingQuery,
    ) =>
      admit('read-spending', () =>
        readSpending(dependencies, caller, targetUserId, query),
      ),
    setAllowance: (caller: AdminCaller, command: SetAllowanceCommand) =>
      admit('set-allowance', () =>
        setAllowance(dependencies, caller, command, reportFailure),
      ),
    ...freezeOperations(dependencies, admit, reportFailure),
    stopAdmission,
    settled,
  });
}

export type AdminOperations = ReturnType<typeof createAdminOperations>;
