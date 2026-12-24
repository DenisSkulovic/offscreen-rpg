// The local operator's Usage actions: scripted limits, live accounts and their allowance. Used by
// the `pnpm dev:play` provisioning scripts, which log in as the migrator (the only login besides local Admin that may set
// limits), and by the end-to-end stack. Each action takes the services of the built
// `@offscreen/usage/administration` module and a database, and writes in one Usage finance
// transaction. Only an amount the operator names replaces a limit.
import { randomUUID } from 'node:crypto';

type Mode = 'scripted' | 'live';
type Window = 'lifetime' | 'day';
interface Scope {
  readonly source: string | null;
  readonly provider: string | null;
  readonly item: string | null;
}
type Row = Readonly<Record<string, unknown>>;

/** What the actions use of a database transaction. */
export interface OperatorTransaction {
  execute(statement: string): Promise<{ readonly rows: readonly Row[] }>;
}

/** What the actions use of the migrator's database. */
export interface OperatorDatabase extends OperatorTransaction {
  readonly $client: {
    query(
      statement: string,
      values: unknown[],
    ): Promise<{ readonly rows: readonly Row[] }>;
  };
}

interface Limit {
  readonly mode: Mode;
  readonly accountId: string | null;
  readonly window: Window;
  readonly amountMicrousd: bigint;
}
interface Actor {
  readonly operatorId: string;
  readonly reason: string;
}
export interface LimitChange extends Limit, Actor {
  readonly changeId: string;
  readonly expectedVersion: number | null;
  readonly scope: Scope;
}
interface Refused {
  readonly status: 'denied';
  readonly reason: string;
}

/**
 * What the actions use of `@offscreen/usage/administration`. Only Admin may import that entry, so
 * it is described here; `usage-database.ts` passes the real services, which the compiler compares.
 */
export interface UsageAdministration {
  readonly finance: {
    financeTransaction<T>(
      db: OperatorDatabase,
      body: (tx: OperatorTransaction, fin: unknown) => Promise<T>,
    ): Promise<
      | { readonly status: 'committed'; readonly value: T }
      | { readonly status: 'conflict' | 'commitUnknown' }
      | Refused
    >;
  };
  readonly accounts: {
    createAccount(
      tx: OperatorTransaction,
      fin: unknown,
      userId: string,
    ): Promise<
      { readonly status: 'account'; readonly accountId: string } | Refused
    >;
  };
  readonly limits: {
    setLimit(
      tx: OperatorTransaction,
      fin: unknown,
      change: LimitChange,
    ): Promise<
      { readonly status: 'set' | 'retired' | 'existing' | 'conflict' } | Refused
    >;
  };
  readonly reports: {
    readPlatformLimits(
      db: OperatorTransaction,
      input: { readonly mode: Mode },
    ): Promise<{
      readonly limits: readonly {
        readonly scope: Scope;
        readonly window: string;
        readonly limitMicrousd: bigint;
      }[];
    }>;
    readAccountUsage(
      db: OperatorDatabase,
      input: { readonly userId: string; readonly mode: Mode },
    ): Promise<{ readonly status: 'account' | 'account_missing' }>;
  };
}

const USD = 1_000_000n;

/** Simulated money for scripted stories: 1000 USD for the platform, in total and per day; 20 USD per account. */
const SCRIPTED = {
  platform: { lifetime: 1000n * USD, day: 1000n * USD },
  account: 20n * USD,
};
const WINDOWS = ['lifetime', 'day'] as const;
/** What the operator's limits count: all usage. */
const ALL_USAGE: Scope = { source: null, provider: null, item: null };

const SCRIPTED_ACTOR: Actor = {
  operatorId: 'operator-development',
  reason: 'local scripted story provisioning',
};
const LIVE_ACTOR: Actor = {
  operatorId: 'operator-live-bootstrap',
  reason: 'local live account provisioning',
};

/** Runs `body` in one finance transaction; anything thrown in it rolls everything back. */
async function inTransaction<T>(
  usage: UsageAdministration,
  db: OperatorDatabase,
  body: (tx: OperatorTransaction, fin: unknown) => Promise<T>,
): Promise<T> {
  const result = await usage.finance.financeTransaction(db, body);
  if (result.status !== 'committed') {
    throw new Error(
      `Usage transaction ${result.status}${result.status === 'denied' ? `: ${result.reason}` : ''}`,
    );
  }
  return result.value;
}

/** Usage's administration inside one finance transaction. */
interface OpenTransaction {
  readonly usage: UsageAdministration;
  readonly tx: OperatorTransaction;
  readonly fin: unknown;
}

const setLimit = (
  { usage, tx, fin }: OpenTransaction,
  limit: Limit,
  actor: Actor,
  expectedVersion: number | null,
) =>
  usage.limits.setLimit(tx, fin, {
    changeId: randomUUID(),
    expectedVersion,
    scope: ALL_USAGE,
    ...limit,
    ...actor,
  });

type LimitAnswer = Awaited<ReturnType<typeof setLimit>>;

const limitNotSet = (result: LimitAnswer) =>
  new Error(
    `Usage setLimit: ${result.status === 'denied' ? result.reason : result.status}`,
  );

/** Sets a limit where its mode, scope and window has none. Returns whether it set one. */
async function setLimitIfAbsent(
  open: OpenTransaction,
  limit: Limit,
  actor: Actor,
): Promise<boolean> {
  const result = await setLimit(open, limit, actor, null);
  if (result.status === 'set') {
    return true;
  }
  // An expected version of `null` asserts there is no limit yet; a mismatch means there is one.
  if (result.status === 'denied' && result.reason === 'version_mismatch') {
    return false;
  }
  throw limitNotSet(result);
}

async function createAccount(
  { usage, tx, fin }: OpenTransaction,
  userId: string,
): Promise<string> {
  const account = await usage.accounts.createAccount(tx, fin, userId);
  if (account.status !== 'account') {
    throw new Error(`Usage createAccount: ${account.reason}`);
  }
  return account.accountId;
}

const scriptedAccountLimit = (accountId: string): Limit => ({
  mode: 'scripted',
  accountId,
  window: 'lifetime',
  amountMicrousd: SCRIPTED.account,
});

/** Whether scripted play was provisioned: the platform then has its scripted lifetime limit. */
async function isScriptedProvisioned({
  usage,
  tx,
}: OpenTransaction): Promise<boolean> {
  const { limits } = await usage.reports.readPlatformLimits(tx, {
    mode: 'scripted',
  });
  return limits.some(
    ({ window, scope }) =>
      window === 'lifetime' &&
      scope.source === null &&
      scope.provider === null &&
      scope.item === null,
  );
}

/**
 * `provision-scripted`: the scripted platform limits and, for every account, its
 * scripted allowance, where absent. Live is never touched. Returns how many limits it set.
 */
export function provisionScripted(
  usage: UsageAdministration,
  db: OperatorDatabase,
): Promise<number> {
  return inTransaction(usage, db, async (tx, fin) => {
    const { rows } = await tx.execute(
      'select id::text as id from usage_account order by id',
    );
    const limits = [
      ...WINDOWS.map((window) => ({
        mode: 'scripted' as const,
        accountId: null,
        window,
        amountMicrousd: SCRIPTED.platform[window],
      })),
      ...rows.map(({ id }) => scriptedAccountLimit(String(id))),
    ];
    let set = 0;
    for (const limit of limits) {
      if (await setLimitIfAbsent({ usage, tx, fin }, limit, SCRIPTED_ACTOR)) {
        set += 1;
      }
    }
    return set;
  });
}

/** For the end-to-end stack: a fresh user's account with its scripted allowance. */
export function fundScriptedAccount(
  usage: UsageAdministration,
  db: OperatorDatabase,
  userId: string,
): Promise<string> {
  return inTransaction(usage, db, async (tx, fin) => {
    const open = { usage, tx, fin };
    const accountId = await createAccount(open, userId);
    await setLimitIfAbsent(
      open,
      scriptedAccountLimit(accountId),
      SCRIPTED_ACTOR,
    );
    return accountId;
  });
}

/** An amount in USD with at most six decimals, as micro-USD. */
export function parseUsd(text: string): bigint {
  const [, whole, decimals = ''] =
    /^(\d{1,9})(?:\.(\d{1,6}))?$/.exec(text) ?? [];
  if (whole === undefined) {
    throw new Error(`not an amount in USD: ${text}`);
  }
  return BigInt(whole) * USD + BigInt(decimals.padEnd(6, '0'));
}

/**
 * The version of the account's live allowance, or null without one. A retired allowance keeps its
 * version, which Usage's account read does not list.
 */
async function readLiveVersion(
  db: OperatorDatabase,
  userId: string,
): Promise<number | null> {
  const { rows } = await db.$client.query(
    `select l.version from usage_limit l join usage_account a on a.id = l.account_id
       where a.user_id = $1 and l.mode = 'live' and l."window" = 'lifetime'
         and l.source is null and l.provider is null and l.item is null`,
    [userId],
  );
  return rows[0] === undefined ? null : Number(rows[0].version);
}

/**
 * `provision-live`: the user's account, created when there is none. A given amount becomes its
 * live lifetime allowance. Its scripted allowance follows once scripted play is provisioned.
 * It never unfreezes spending.
 */
export async function provisionLive(
  usage: UsageAdministration,
  db: OperatorDatabase,
  userId: string,
  amountMicrousd?: bigint,
): Promise<{ accountId: string; created: boolean; limitsSet: number }> {
  const before = await usage.reports.readAccountUsage(db, {
    userId,
    mode: 'live',
  });
  // Read before the transaction: the script's pool has one connection.
  const version = await readLiveVersion(db, userId);
  return inTransaction(usage, db, async (tx, fin) => {
    const open = { usage, tx, fin };
    const accountId = await createAccount(open, userId);
    let limitsSet = 0;
    if (amountMicrousd !== undefined) {
      const limit = {
        mode: 'live',
        accountId,
        window: 'lifetime',
        amountMicrousd,
      } as const;
      const result = await setLimit(open, limit, LIVE_ACTOR, version);
      if (result.status !== 'set') {
        throw limitNotSet(result);
      }
      limitsSet += 1;
    }
    if (
      (await isScriptedProvisioned(open)) &&
      (await setLimitIfAbsent(
        open,
        scriptedAccountLimit(accountId),
        LIVE_ACTOR,
      ))
    ) {
      limitsSet += 1;
    }
    return { accountId, created: before.status !== 'account', limitsSet };
  });
}
