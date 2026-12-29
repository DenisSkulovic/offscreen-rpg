import type { Db, Executor } from '@offscreen/db';
import type { AccountRepository } from '../allowance/accounts/account.repository.js';
import type { FreezeState } from '../allowance/accounts/account.rules.js';
import type { DatabaseClockRepository } from '../db/database-clock.repository.js';
import { refused } from '../transaction/refusal.rules.js';
import { MAX_PAGE } from '../input/input-value.schema.js';
import type { Mode } from '../input/input-value.schema.js';
import type { LimitService } from '../allowance/limits/limit.service.js';
import { canonicalDecimal, parseDecimal } from '../money/money.rules.js';
import { toAttemptView, toLimitUsages } from './usage-report.mapper.js';
import type { AccountListRepository } from './account-list.repository.js';
import type {
  OperationSelector,
  UsageReportRepository,
} from './usage-report.repository.js';
import {
  sortByRoute,
  toModeTotals,
  toProvisional,
  totalAllocations,
} from './usage-report.rules.js';
import type { TotalRows } from './usage-report.rules.js';
import { spendingInput } from './usage-report.schema.js';
import type { SpendingInput } from './usage-report.schema.js';
import type {
  AccountFreeze,
  AccountPosition,
  AccountSpending,
  AccountUsage,
  AttemptView,
  LimitUsage,
  ListedAccount,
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
    private readonly accountList: AccountListRepository,
    private readonly accounts: AccountRepository,
    private readonly limits: LimitService,
    private readonly clock: DatabaseClockRepository,
  ) {}

  /** Finds one operation by id or task key, with its attempts and totals (USG-35). */
  async findOperation(
    db: Executor,
    by: OperationSelector,
  ): Promise<OperationView | undefined> {
    const op = await this.reports.findOperation(db, by);
    if (op === undefined) {
      return undefined;
    }
    const attempts = await this.listAttempts(db, op.id);
    const costUsd = await this.reports.sumCostUsd(db, op.id);
    const allocations = sortByRoute(
      await this.reports.listAllocations(db, op.id),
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

  /**
   * One page of accounts in the order of what each spent today, the most first, strictly after
   * `after` (USG-71, USG-282). A `limit` outside 1 to 100 is moved to the nearest number inside
   * (USG-275).
   */
  async listUsageAccounts(
    db: Db,
    {
      after,
      limit,
    }: { readonly after: AccountPosition | null; readonly limit: number },
  ): Promise<readonly ListedAccount[]> {
    const size = Math.min(Math.max(Math.trunc(limit), 1), MAX_PAGE);
    return await this.readSnapshot(
      db,
      async (tx) => await this.listAccounts(tx, after, size),
    );
  }

  /** An account's limits and spending in one mode, as of one moment (USG-36). */
  async readAccountUsage(db: Db, input: AccountMode): Promise<AccountUsage> {
    return await this.readSnapshot(
      db,
      async (tx) => await this.readUsage(tx, input),
    );
  }

  /**
   * One page of an account's scopes in `mode`, ordered by the stored scope key (an absent part
   * first), strictly after the scope `after` names (USG-65).
   */
  async readAccountSpending(
    db: Db,
    input: SpendingInput,
  ): Promise<AccountSpending> {
    const parsed = spendingInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    return await this.readSnapshot(
      db,
      async (tx) => await this.readScopePage(tx, parsed.data),
    );
  }

  /**
   * The platform's part of the account read alone, for trusted provisioning, which reads the
   * platform's limits before any account exists (USG-217).
   */
  async readPlatformLimits(
    db: Db,
    { mode }: { readonly mode: Mode },
  ): Promise<{ readonly mode: Mode; readonly limits: readonly LimitUsage[] }> {
    return await this.readSnapshot(db, async (tx) => ({
      mode,
      limits: await this.listLimits(tx, mode, null),
    }));
  }

  /** The user's account and its latest freeze change, with no figure (USG-220, USG-281). */
  async findAccountFreeze(
    db: Db,
    { userId }: { readonly userId: string },
  ): Promise<AccountFreeze> {
    const account = await this.accounts.findByUser(db, userId);
    if (account === undefined) {
      return { kind: 'account_missing' };
    }
    return {
      kind: 'account',
      accountId: account.id,
      freeze: await this.accounts.findLatestFreeze(db, account.id),
    };
  }

  /** The platform's latest freeze change, if any (USG-221). */
  async findPlatformFreeze(db: Db): Promise<FreezeState | undefined> {
    return await this.accounts.findLatestFreeze(db, null);
  }

  /** An operation's attempts in creation order, with who settled each (USG-210). */
  private async listAttempts(
    db: Executor,
    operationId: string,
  ): Promise<readonly AttemptView[]> {
    const attempts = await this.reports.listAttempts(db, operationId);
    const reporters = await this.reports.listReporters(db, operationId);
    return attempts.map((attempt) =>
      toAttemptView(
        attempt,
        reporters.find(({ attemptId }) => attemptId === attempt.id)?.reporter ??
          null,
      ),
    );
  }

  /** Runs several reads against one state of the database (USG-213). */
  private async readSnapshot<T>(
    db: Db,
    read: (tx: Executor) => Promise<T>,
  ): Promise<T> {
    return await db.transaction(read, {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
  }

  private async listAccounts(
    db: Executor,
    after: AccountPosition | null,
    size: number,
  ): Promise<readonly ListedAccount[]> {
    const at = await this.clock.readTime(db);
    const accounts = await this.accountList.listAccountsBySpending(db, {
      at,
      after,
      size,
    });
    const ids = accounts.map(({ id }) => id);
    const rows = await this.readTotalRows(db, ids);
    const freezes = await this.reports.listLatestFreezes(db, ids);
    return accounts.map((account) => ({
      userId: account.userId,
      createdAt: account.createdAt,
      frozen: freezes.some(
        ({ accountId, frozen }) => accountId === account.id && frozen,
      ),
      spentTodayMicrousd: account.spentTodayMicrousd,
      modes: {
        scripted: toModeTotals(rows, account.id, 'scripted'),
        live: toModeTotals(rows, account.id, 'live'),
      },
    }));
  }

  private async readTotalRows(
    db: Executor,
    accountIds: readonly string[],
  ): Promise<TotalRows> {
    return {
      allowances: await this.reports.listAllowances(db, accountIds),
      spent: await this.reports.listSpent(db, accountIds),
      provisional: await this.reports.listProvisional(db, accountIds),
    };
  }

  private async readUsage(
    db: Executor,
    { userId, mode }: AccountMode,
  ): Promise<AccountUsage> {
    const account = await this.accounts.findByUser(db, userId);
    if (account === undefined) {
      return { kind: 'account_missing' };
    }
    const limits = await this.listLimits(db, mode, account.id);
    const provisional = await this.reports.listProvisional(db, [account.id]);
    return {
      kind: 'account',
      accountId: account.id,
      mode,
      provisionalMicrousd: toProvisional(provisional, account.id, mode),
      limits,
    };
  }

  /** The limits of the account and the platform's, or the platform's alone for null. */
  private async listLimits(
    db: Executor,
    mode: Mode,
    accountId: string | null,
  ): Promise<readonly LimitUsage[]> {
    const at = await this.clock.readTime(db);
    const counted = await this.limits.countActiveLimits(db, {
      mode,
      accountId,
      at,
    });
    return toLimitUsages(counted);
  }

  private async readScopePage(
    db: Executor,
    { userId, mode, after, limit }: SpendingInput,
  ): Promise<AccountSpending> {
    const account = await this.accounts.findByUser(db, userId);
    if (account === undefined) {
      return { kind: 'account_missing' };
    }
    const meters = await this.reports.listMeterPage(db, {
      accountId: account.id,
      mode,
      after,
      limit,
    });
    return {
      kind: 'page',
      scopes: meters.map((meter) => ({
        source: meter.source,
        provider: meter.provider,
        item: meter.item,
        settledMicrousd: meter.settledMicrousd,
        heldMicrousd: meter.heldMicrousd,
      })),
    };
  }
}
