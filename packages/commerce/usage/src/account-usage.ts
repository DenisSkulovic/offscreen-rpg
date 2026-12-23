import { and, asc, eq, gt } from 'drizzle-orm';
import type { Db, Executor } from '@offscreen/db';
import { LimitCountRepository } from './counting/limit-count.repository.js';
import type { CountedLimit } from './counting/limit-count.rules.js';
import { LimitCountingService } from './counting/limit-counting.service.js';
import { LedgerRepository } from './ledger/ledger.repository.js';
import { usageAccount, usageMeter, WINDOWS } from './db/tables/index.js';
import { spendingInput, type Mode, type SpendingInput } from './inputs.js';
import { latestFreeze, type FreezeState } from './freeze.js';
import { scopeKeyOf, type Scope } from './meters/meter.rules.js';
import { ReconciliationRepository } from './reconciling/reconciliation.repository.js';
import { denied, type Refusal } from './finance/refusal.rules.js';

/* The account read (USG-36): every active limit with what it counts now. */

const counting = new LimitCountingService(new LimitCountRepository());
const ledger = new LedgerRepository();
const reconciliations = new ReconciliationRepository();

export interface LimitUsage {
  /** The account the limit belongs to; none for the platform's. */
  readonly accountId: string | null;
  readonly scope: Scope;
  readonly window: (typeof WINDOWS)[number];
  /** Whole minutes of an `elapsed` window; null for every other window. */
  readonly durationMinutes: number | null;
  readonly limitMicrousd: bigint;
  readonly version: number;
  /** The current period; none for `lifetime`, and none for an elapsed limit with no current window. */
  readonly periodStart: string | null;
  readonly periodEnd: string | null;
  /** What the limit counts: settled in its current window plus everything held in its scope. */
  readonly countedMicrousd: bigint;
  readonly settledMicrousd: bigint;
  readonly heldMicrousd: bigint;
  readonly remainingMicrousd: bigint;
}

export type AccountUsage =
  | { readonly status: 'account_missing' }
  | {
      readonly status: 'account';
      readonly accountId: string;
      /** The account's own latest freeze change; the platform's is `readPlatformFreeze`'s. */
      readonly freeze: FreezeState | null;
      readonly mode: Mode;
      /** What of the account's settled money is an estimate that may still be corrected. */
      readonly provisionalMicrousd: bigint;
      /** The account's limits, then the platform's, in this mode. */
      readonly limits: readonly LimitUsage[];
    };

/** USG-36: an account's limits and spending in one mode, as of one moment. */
export function readAccountUsage(
  db: Db,
  input: { readonly userId: string; readonly mode: Mode },
): Promise<AccountUsage> {
  return db.transaction((tx) => accountUsage(tx, input), {
    isolationLevel: 'repeatable read',
    accessMode: 'read only',
  });
}

async function accountUsage(
  db: Executor,
  input: { readonly userId: string; readonly mode: Mode },
): Promise<AccountUsage> {
  const [account] = await db
    .select()
    .from(usageAccount)
    .where(eq(usageAccount.userId, input.userId));
  if (account === undefined) {
    return { status: 'account_missing' };
  }
  const counted = await counting.countLimits(
    db,
    {
      mode: input.mode,
      accountId: account.id,
      at: await ledger.readClockTime(db),
    },
    await counting.readActiveLimits(db, input.mode, account.id),
  );
  const provisional = await reconciliations.readProvisional(db, [account.id]);
  return {
    status: 'account',
    accountId: account.id,
    freeze: await latestFreeze(db, account.id),
    mode: input.mode,
    provisionalMicrousd: provisional(account.id, input.mode),
    limits: usageOf(counted),
  };
}

/** The counted limits as the reads report them: the account's, then the platform's, in a stable order. */
function usageOf(counted: readonly CountedLimit[]): LimitUsage[] {
  const order = (c: CountedLimit) =>
    JSON.stringify([
      c.limit.accountId === null,
      scopeKeyOf(c.limit),
      WINDOWS.indexOf(c.limit.window),
      c.limit.durationMinutes,
    ]);
  return [...counted]
    .sort((a, b) => order(a).localeCompare(order(b)))
    .map((c) => ({
      accountId: c.limit.accountId,
      scope: {
        source: c.limit.source,
        provider: c.limit.provider,
        item: c.limit.item,
      },
      window: c.limit.window,
      durationMinutes: c.limit.durationMinutes,
      limitMicrousd: c.limit.amountMicrousd,
      version: c.limit.version,
      periodStart: c.periodStart,
      periodEnd: c.periodEnd,
      countedMicrousd: c.countedMicrousd,
      settledMicrousd: c.settledMicrousd,
      heldMicrousd: c.heldMicrousd,
      remainingMicrousd: c.remainingMicrousd,
    }));
}

/**
 * USG-36: the platform's part of the account read alone, for trusted provisioning, which reads
 * the platform's limits before any account exists.
 */
export function readPlatformLimits(
  db: Db,
  input: { readonly mode: Mode },
): Promise<{ readonly mode: Mode; readonly limits: readonly LimitUsage[] }> {
  return db.transaction(
    async (tx) => {
      const at = await ledger.readClockTime(tx);
      const counted = await counting.countLimits(
        tx,
        { mode: input.mode, accountId: null, at },
        await counting.readActiveLimits(tx, input.mode, null),
      );
      return { mode: input.mode, limits: usageOf(counted) };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}

export interface ScopeSpending extends Scope {
  readonly settledMicrousd: bigint;
  readonly heldMicrousd: bigint;
}

export type AccountSpending =
  | { readonly status: 'account_missing' }
  | { readonly status: 'page'; readonly scopes: readonly ScopeSpending[] }
  | Refusal;

/**
 * USG-65: one page of an account's scopes in `mode`, ordered by the stored scope key (an absent
 * part first), strictly after the scope `after` names. A page shorter than `limit` is the last.
 */
export async function readAccountSpending(
  db: Db,
  input: SpendingInput,
): Promise<AccountSpending> {
  const parsed = spendingInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { userId, mode, after, limit } = parsed.data;
  return db.transaction(
    async (tx) => {
      const [account] = await tx
        .select({ id: usageAccount.id })
        .from(usageAccount)
        .where(eq(usageAccount.userId, userId));
      if (account === undefined) {
        return { status: 'account_missing' };
      }
      const rows = await tx
        .select()
        .from(usageMeter)
        .where(
          and(
            eq(usageMeter.mode, mode),
            eq(usageMeter.accountId, account.id),
            after ? gt(usageMeter.scopeKey, scopeKeyOf(after)) : undefined,
          ),
        )
        .orderBy(asc(usageMeter.scopeKey))
        .limit(limit);
      return {
        status: 'page',
        scopes: rows.map((m) => ({
          source: m.source,
          provider: m.provider,
          item: m.item,
          settledMicrousd: m.settledMicrousd,
          heldMicrousd: m.heldMicrousd,
        })),
      };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}
