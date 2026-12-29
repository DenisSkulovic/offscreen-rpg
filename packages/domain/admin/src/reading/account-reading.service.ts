import { randomUUID } from 'node:crypto';
import type { UserDirectoryService } from '@offscreen/authn';
import type { Mode } from '@offscreen/usage/administration';
import {
  accountFreezeSchema,
  accountUsageSchema,
  adminAccountSchema,
  adminAccountsSchema,
  platformFreezeSchema,
  spendingPageSchema,
  type AccountFreeze,
  type AccountUsage,
  type AdminAccount,
  type AdminAccounts,
  type AdminMe,
  type PlatformFreeze,
  type SpendingPage,
  type SpendingQuery,
  type UsageAccounts,
  type UsageAccountsQuery,
  type UsageScope,
} from '../schemas/index.js';
import { usageAccountsPageSchema } from '../schemas/freeze.schema.js';
import { ENTER_CONTROL, mapSummaryGrants } from '../access/access.rules.js';
import type { AccessService } from '../access/access.service.js';
import { refused, succeeded } from '../access/admin-result.mapper.js';
import type { AdminCaller, AdminResult } from '../access/admin-result.types.js';
import {
  toDisclosureEntry,
  toListedEntries,
  toSummaryListEntries,
} from '../access/audit.mapper.js';
import { inStep } from '../failures/failures.mapper.js';
import type { UsageClient } from '../usage/usage.client.js';
import {
  toAccountFreeze,
  toAccountAfter,
  toAccountPage,
  toBothModes,
  toFreeze,
  toModeFigures,
  toSpendingPage,
} from './usage-figures.mapper.js';

/** Scopes shown in one page of spending, and accounts shown in one page of the list. */
const PAGE_SIZE = 50;

/** What one account disclosure reads, and the shape it must have before it is released. */
interface AccountRead<T> {
  schema: { parse(value: unknown): T };
  read: (observedAt: string) => Promise<unknown>;
}

/*
 * What an operator may see. Each read checks the grant, reads, waits for the audit row to be
 * saved, then checks the session and grants again before returning anything. Every read of
 * Usage throws on any failure: the answer is `unavailable`, never partial totals.
 */
export class AccountReadingService {
  constructor(
    private readonly access: AccessService,
    private readonly usage: UsageClient,
    private readonly users: Pick<
      UserDirectoryService,
      'findSummary' | 'listSummaries'
    >,
  ) {}

  /** The caller's own actions; says nothing about any account. */
  async describeCaller(caller: AdminCaller): Promise<AdminResult<AdminMe>> {
    if (!this.access.findGrant(caller.actorId, ENTER_CONTROL)) {
      return refused('forbidden');
    }
    const refusal = await this.access.whyNoLongerAllowed(caller, [
      ENTER_CONTROL,
    ]);
    if (refusal) {
      return refused(refusal);
    }
    const actions = this.access
      .listUnexpiredGrants(caller.actorId)
      .map((grant) => grant.action);
    return succeeded({
      environment: this.access.environment,
      actions: [...new Set(actions)],
    });
  }

  async listAccounts(caller: AdminCaller): Promise<AdminResult<AdminAccounts>> {
    const shell = this.access.findGrant(caller.actorId, ENTER_CONTROL);
    if (!shell) {
      return refused('forbidden');
    }
    const summaryGrants = mapSummaryGrants(
      this.access.listUnexpiredGrants(caller.actorId),
    );
    const accounts = await inStep(
      'account-lookup',
      this.users.listSummaries([...summaryGrants.keys()]),
    );
    const response = adminAccountsSchema.parse({
      accounts,
      observedAt: this.access.observedAt(),
    });
    const userIds = response.accounts.map(({ userId }) => userId);
    return this.access.releaseAudited(
      caller,
      toSummaryListEntries(shell, summaryGrants, userIds, randomUUID()),
      userIds.map((resourceUserId) => ({
        action: 'account.summary.read' as const,
        resourceUserId,
      })),
      response,
    );
  }

  async readAccount(
    caller: AdminCaller,
    targetUserId: string,
  ): Promise<AdminResult<AdminAccount>> {
    const action = 'account.summary.read';
    const allowed = await this.access.checkTarget(caller, action, targetUserId);
    if (!allowed.ok) {
      return allowed;
    }
    const account = await inStep(
      'account-lookup',
      this.users.findSummary(targetUserId),
    );
    if (!account) {
      return this.access.refuseTarget(action, allowed.shell);
    }
    const response = adminAccountSchema.parse({
      ...account,
      observedAt: this.access.observedAt(),
    });
    return this.access.releaseAudited(
      caller,
      [toDisclosureEntry(allowed.grant, action, targetUserId, randomUUID())],
      [allowed.permission],
      response,
    );
  }

  readUsage(
    caller: AdminCaller,
    targetUserId: string,
  ): Promise<AdminResult<AccountUsage>> {
    return this.discloseAccount(caller, targetUserId, {
      schema: accountUsageSchema,
      read: (observedAt) => this.readBothModes(targetUserId, observedAt),
    });
  }

  /** One account's freeze by itself, so that no failing figure keeps it from being changed. */
  readFreeze(
    caller: AdminCaller,
    targetUserId: string,
  ): Promise<AdminResult<AccountFreeze>> {
    return this.discloseAccount(caller, targetUserId, {
      schema: accountFreezeSchema,
      read: async (observedAt) => {
        const own = await this.usage.readAccountFreeze(targetUserId);
        const platform = await this.usage.readPlatformFreeze();
        return toAccountFreeze(own, platform, observedAt);
      },
    });
  }

  /** A later page of one mode's spending, resumed after the previous page's `next`. */
  readSpending(
    caller: AdminCaller,
    targetUserId: string,
    { mode, cursor }: SpendingQuery,
  ): Promise<AdminResult<SpendingPage>> {
    return this.discloseAccount(caller, targetUserId, {
      schema: spendingPageSchema,
      read: async (observedAt) => {
        const page = await this.readSpendingPage(targetUserId, mode, cursor);
        return page.status === 'page'
          ? { ...page, observedAt }
          : { status: 'missingAccount', observedAt };
      },
    });
  }

  /** Usage's own account records only: no name, email or other identity is read. */
  async listUsageAccounts(
    caller: AdminCaller,
    query: UsageAccountsQuery,
  ): Promise<AdminResult<UsageAccounts>> {
    const allowed = this.access.checkUntargeted(caller, 'account.usage.read');
    if (!allowed.ok) {
      return allowed;
    }
    const parsed = usageAccountsPageSchema.safeParse(query);
    if (!parsed.success) {
      return refused('invalid_request');
    }
    // One account more than a page, to tell whether another page exists.
    const read = await this.access.readWhileGranted(
      caller,
      allowed.permission,
      () =>
        this.usage.listAccounts(
          toAccountAfter(parsed.data.cursor),
          PAGE_SIZE + 1,
        ),
    );
    if (!read.ok) {
      return read;
    }
    const response = toAccountPage(
      read.value,
      PAGE_SIZE,
      this.access.observedAt(),
    );
    return this.access.releaseAudited(
      caller,
      toListedEntries(
        allowed.grant,
        response.accounts.map(({ userId }) => userId),
        randomUUID(),
      ),
      [allowed.permission],
      response,
    );
  }

  async readPlatformFreeze(
    caller: AdminCaller,
  ): Promise<AdminResult<PlatformFreeze>> {
    const allowed = this.access.checkUntargeted(caller, 'platform.freeze.set');
    if (!allowed.ok) {
      return allowed;
    }
    const state = await this.access.readWhileGranted(
      caller,
      allowed.permission,
      () => this.usage.readPlatformFreeze(),
    );
    if (!state.ok) {
      return state;
    }
    const response = platformFreezeSchema.parse({
      freeze: toFreeze(state.value),
      observedAt: this.access.observedAt(),
    });
    return this.access.releaseUnaudited(caller, [allowed.permission], response);
  }

  /** The read under a current grant, the audit row, then the session and grants again. */
  private async discloseAccount<T>(
    caller: AdminCaller,
    targetUserId: string,
    { schema, read }: AccountRead<T>,
  ): Promise<AdminResult<T>> {
    const action = 'account.usage.read';
    const allowed = await this.access.checkExistingTarget(
      caller,
      action,
      targetUserId,
    );
    if (!allowed.ok) {
      return allowed;
    }
    const figures = await this.access.readWhileGranted(
      caller,
      allowed.permission,
      () => read(this.access.observedAt()),
    );
    if (!figures.ok) {
      return figures;
    }
    const response = schema.parse(figures.value);
    return this.access.releaseAudited(
      caller,
      [toDisclosureEntry(allowed.grant, action, targetUserId, randomUUID())],
      [allowed.permission],
      response,
    );
  }

  private async readBothModes(userId: string, observedAt: string) {
    const scripted = await this.readMode(userId, 'scripted');
    const live = await this.readMode(userId, 'live');
    return toBothModes(scripted, live, observedAt);
  }

  private async readMode(userId: string, mode: Mode) {
    const usage = await this.usage.readAccountUsage(userId, mode);
    const spending = await this.readSpendingPage(userId, mode, null);
    return toModeFigures(usage, spending);
  }

  /** One page of the account's spending by scope after `after`. Throws when Usage refuses. */
  private async readSpendingPage(
    userId: string,
    mode: Mode,
    after: UsageScope | null,
  ) {
    const page = await this.usage.readAccountSpending(
      userId,
      mode,
      after,
      PAGE_SIZE + 1,
    );
    if (page.kind === 'refused') {
      throw new Error(`Usage refused the spending read: ${page.code}`);
    }
    return page.kind === 'account_missing'
      ? { status: 'account_missing' as const }
      : toSpendingPage(page, PAGE_SIZE);
  }
}
