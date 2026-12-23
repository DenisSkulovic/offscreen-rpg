import type { Db, Executor } from '@offscreen/db';
import type { AccountRepository } from '../allowance/accounts/account.repository.js';
import type { FreezeState } from '../allowance/accounts/account.rules.js';
import type { DatabaseClockRepository } from '../db/database-clock.repository.js';
import { denied } from '../transaction/refusal.rules.js';
import { MAX_PAGE, type Mode } from '../input/input-value.schema.js';
import type { LimitService } from '../allowance/limits/limit.service.js';
import { canonicalDecimal, parseDecimal } from '../money/money.rules.js';
import { toAttemptView, toLimitUsages } from './usage-report.mapper.js';
import type {
  OperationSelector,
  UsageReportRepository,
} from './usage-report.repository.js';
import { sortByRoute, totalAllocations } from './usage-report.rules.js';
import { spendingInput, type SpendingInput } from './usage-report.schema.js';
import type {
  AccountSpending,
  AccountUsage,
  AttemptView,
  LimitUsage,
  ListedAccount,
  ModeTotals,
  OperationView,
} from './usage-report.types.js';

interface AccountMode {
  readonly userId: string;
  readonly mode: Mode;
}

/**
 * Every read for people and consumers: one operation, an account's usage and spending, the account
 * list, and the platform's limits and freeze. It takes no lock and writes nothing.
 */
export class UsageReportService {
  constructor(
    private readonly reports: UsageReportRepository,
    private readonly accounts: AccountRepository,
    private readonly limits: LimitService,
    private readonly clock: DatabaseClockRepository,
  ) {}

  /** USG-35: one operation by id or task key, with its attempts and totals. */
  async readOperation(
    db: Executor,
    by: OperationSelector,
  ): Promise<OperationView | undefined> {
    const op = await this.reports.findOperation(db, by);
    if (op === undefined) {
      return undefined;
    }
    const attempts = await this.readAttempts(db, op.id);
    const costUsd = await this.reports.sumCostUsd(db, op.id);
    const allocations = sortByRoute(
      await this.reports.readAllocations(db, op.id),
    );
    return {
      operationId: op.id,
      taskKey: op.taskKey,
      mode: op.mode,
      accountId: op.accountId,
      actorId: op.actorId,
      purpose: op.purpose,
      storyId: op.storyId,
      execution: op.execution,
      capMicrousd: op.capMicrousd,
      maxAttempts: op.maxAttempts,
      deadline: op.deadline,
      openedAt: op.openedAt,
      closedAt: op.closedAt,
      outcome: op.outcome,
      settledUsd: canonicalDecimal(parseDecimal(costUsd ?? '0')),
      ...totalAllocations(op.closedAt !== null, allocations),
      allocations,
      attempts,
    };
  }

  /** USG-71: one page of accounts in user-identifier order, strictly after `after`. */
  listUsageAccounts(
    db: Db,
    { after, limit }: { readonly after: string | null; readonly limit: number },
  ): Promise<readonly ListedAccount[]> {
    const size = Math.min(Math.max(Math.trunc(limit), 1), MAX_PAGE);
    return this.readSnapshot(db, (tx) => this.readAccountPage(tx, after, size));
  }

  /** USG-36: an account's limits and spending in one mode, as of one moment. */
  readAccountUsage(db: Db, input: AccountMode): Promise<AccountUsage> {
    return this.readSnapshot(db, (tx) => this.readUsage(tx, input));
  }

  /**
   * USG-65: one page of an account's scopes in `mode`, ordered by the stored scope key (an absent
   * part first), strictly after the scope `after` names. A page shorter than `limit` is the last.
   */
  async readAccountSpending(
    db: Db,
    input: SpendingInput,
  ): Promise<AccountSpending> {
    const parsed = spendingInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    return this.readSnapshot(db, (tx) => this.readScopePage(tx, parsed.data));
  }

  /**
   * USG-36: the platform's part of the account read alone, for trusted provisioning, which reads
   * the platform's limits before any account exists.
   */
  readPlatformLimits(
    db: Db,
    input: { readonly mode: Mode },
  ): Promise<{ readonly mode: Mode; readonly limits: readonly LimitUsage[] }> {
    return this.readSnapshot(db, async (tx) => ({
      mode: input.mode,
      limits: await this.readLimits(tx, input.mode, null),
    }));
  }

  /** USG-36: the platform's freeze alone. */
  readPlatformFreeze(db: Db): Promise<FreezeState | null> {
    return this.accounts.findLatestFreeze(db, null);
  }

  /** Runs several reads against one state of the database. */
  private readSnapshot<T>(
    db: Db,
    read: (tx: Executor) => Promise<T>,
  ): Promise<T> {
    return db.transaction(read, {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
  }

  /** An operation's attempts in creation order, with who settled each. */
  private async readAttempts(
    db: Executor,
    operationId: string,
  ): Promise<AttemptView[]> {
    const attempts = await this.reports.readAttempts(db, operationId);
    const charges = await this.reports.readReporters(db, operationId);
    return attempts.map((a) =>
      toAttemptView(
        a,
        charges.find((x) => x.attemptId === a.id)?.reporter ?? null,
      ),
    );
  }

  private async readAccountPage(
    db: Executor,
    after: string | null,
    size: number,
  ): Promise<ListedAccount[]> {
    const accounts = await this.accounts.readPage(db, after, size);
    const totals = await this.readTotals(
      db,
      accounts.map((a) => a.id),
    );
    const listed: ListedAccount[] = [];
    for (const account of accounts) {
      const freeze = await this.accounts.findLatestFreeze(db, account.id);
      listed.push({
        userId: account.userId,
        createdAt: account.createdAt,
        frozen: freeze?.frozen ?? false,
        modes: {
          scripted: totals(account.id, 'scripted'),
          live: totals(account.id, 'live'),
        },
      });
    }
    return listed;
  }

  private async readTotals(db: Executor, ids: readonly string[]) {
    const allowances = await this.reports.readAllowances(db, ids);
    const spent = await this.reports.readSpent(db, ids);
    const provisional = await this.reports.readProvisional(db, ids);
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

  private async readUsage(
    db: Executor,
    { userId, mode }: AccountMode,
  ): Promise<AccountUsage> {
    const account = await this.accounts.findByUser(db, userId);
    if (account === undefined) {
      return { status: 'account_missing' };
    }
    const limits = await this.readLimits(db, mode, account.id);
    const provisional = await this.reports.readProvisional(db, [account.id]);
    return {
      status: 'account',
      accountId: account.id,
      freeze: await this.accounts.findLatestFreeze(db, account.id),
      mode,
      provisionalMicrousd: provisional(account.id, mode),
      limits,
    };
  }

  private async readScopePage(
    db: Executor,
    { userId, mode, after, limit }: ReturnType<typeof spendingInput.parse>,
  ): Promise<AccountSpending> {
    const account = await this.accounts.findByUser(db, userId);
    if (account === undefined) {
      return { status: 'account_missing' };
    }
    const meters = await this.reports.readMeterPage(db, {
      accountId: account.id,
      mode,
      after,
      limit,
    });
    return {
      status: 'page',
      scopes: meters.map((m) => ({
        source: m.source,
        provider: m.provider,
        item: m.item,
        settledMicrousd: m.settledMicrousd,
        heldMicrousd: m.heldMicrousd,
      })),
    };
  }

  /** The limits of the account (and the platform's), or the platform's alone for null. */
  private async readLimits(
    db: Executor,
    mode: Mode,
    accountId: string | null,
  ): Promise<LimitUsage[]> {
    const at = await this.clock.readTime(db);
    const counted = await this.limits.countActiveLimits(db, {
      mode,
      accountId,
      at,
    });
    return toLimitUsages(counted);
  }
}
