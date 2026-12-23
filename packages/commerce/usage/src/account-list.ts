import { and, asc, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { Db, Executor } from '@offscreen/db';
import { usageAccount, usageLimit, usageMeter } from './db/tables/index.js';
import { latestFreeze } from './freeze.js';
import type { Mode } from './inputs.js';
import { ReconciliationRepository } from './reconciling/reconciliation.repository.js';

/* The operator's list of paying accounts (USG-71). */

export interface ModeTotals {
  /** The lifetime limit over all spending, or none. */
  readonly allowanceMicrousd: bigint | null;
  readonly spentMicrousd: bigint;
  /** What of it is an estimate that may still be corrected. */
  readonly provisionalMicrousd: bigint;
}

export interface ListedAccount {
  readonly userId: string;
  readonly createdAt: string;
  readonly frozen: boolean;
  readonly modes: Readonly<Record<Mode, ModeTotals>>;
}

const reconciliations = new ReconciliationRepository();

async function totalsOf(db: Executor, ids: readonly string[]) {
  const allowances = await db
    .select()
    .from(usageLimit)
    .where(
      and(
        inArray(usageLimit.accountId, [...ids]),
        eq(usageLimit.window, 'lifetime'),
        isNull(usageLimit.source),
        isNull(usageLimit.provider),
        isNull(usageLimit.item),
        isNull(usageLimit.retiredAt),
      ),
    );
  const spent = await db
    .select()
    .from(usageMeter)
    .where(
      and(
        inArray(usageMeter.accountId, [...ids]),
        isNull(usageMeter.source),
        isNull(usageMeter.provider),
        isNull(usageMeter.item),
      ),
    );
  const provisional = await reconciliations.readProvisional(db, ids);
  return (accountId: string, mode: Mode): ModeTotals => ({
    allowanceMicrousd:
      allowances.find((l) => l.accountId === accountId && l.mode === mode)
        ?.amountMicrousd ?? null,
    spentMicrousd:
      spent.find((m) => m.accountId === accountId && m.mode === mode)
        ?.settledMicrousd ?? 0n,
    provisionalMicrousd: provisional(accountId, mode),
  });
}

/** USG-71: one page of accounts in user-identifier order, strictly after `after`. */
export function listUsageAccounts(
  db: Db,
  { after, limit }: { readonly after: string | null; readonly limit: number },
): Promise<readonly ListedAccount[]> {
  const size = Math.min(Math.max(Math.trunc(limit), 1), 100);
  return db.transaction(
    async (tx) => {
      const accounts = await tx
        .select()
        .from(usageAccount)
        .where(after === null ? undefined : gt(usageAccount.userId, after))
        .orderBy(asc(usageAccount.userId))
        .limit(size);
      const totals = await totalsOf(
        tx,
        accounts.map((a) => a.id),
      );
      const listed: ListedAccount[] = [];
      for (const account of accounts) {
        listed.push({
          userId: account.userId,
          createdAt: account.createdAt,
          frozen: (await latestFreeze(tx, account.id))?.frozen ?? false,
          modes: {
            scripted: totals(account.id, 'scripted'),
            live: totals(account.id, 'live'),
          },
        });
      }
      return listed;
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}
