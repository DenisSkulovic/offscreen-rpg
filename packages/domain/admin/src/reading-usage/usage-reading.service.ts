import { randomUUID } from 'node:crypto';
import {
  accountUsageSchema,
  platformFreezeSchema,
  spendingPageSchema,
  usageAccountsQuerySchema,
  type AccountUsage,
  type PlatformFreeze,
  type SpendingPage,
  type SpendingQuery,
  type UsageAccounts,
  type UsageAccountsQuery,
} from '../admin.schema.js';
import { refused } from '../authorizing/admin-result.mapper.js';
import type {
  AdminCaller,
  AdminResult,
} from '../authorizing/admin-result.types.js';
import {
  toDisclosureEntry,
  toListedEntries,
} from '../authorizing/audit.mapper.js';
import type { DisclosureReleaseService } from '../authorizing/disclosure-release.service.js';
import type { PermissionService } from '../authorizing/permission.service.js';
import type { GrantedReadService } from './granted-read.service.js';
import { toAccountPage, toFreeze } from './usage-figures.mapper.js';
import {
  PAGE_SIZE,
  type UsageFiguresService,
} from './usage-figures.service.js';

/** What one account disclosure reads, and the shape it must have before it is released. */
interface AccountRead<T> {
  schema: { parse(value: unknown): T };
  read: (observedAt: string) => Promise<unknown>;
}

/* The staff reads of Usage's figures, of one account, of all of them and of the platform. */
export class UsageReadingService {
  constructor(
    private readonly permissions: PermissionService,
    private readonly reads: GrantedReadService,
    private readonly figures: UsageFiguresService,
    private readonly disclosures: DisclosureReleaseService,
  ) {}

  readUsage(
    caller: AdminCaller,
    targetUserId: string,
  ): Promise<AdminResult<AccountUsage>> {
    return this.discloseAccount(caller, targetUserId, {
      schema: accountUsageSchema,
      read: (observedAt) =>
        this.figures.readBothModes(targetUserId, observedAt),
    });
  }

  /** A later page of one mode's spending, resumed after the previous page's `next`. */
  readSpending(
    caller: AdminCaller,
    targetUserId: string,
    { mode, after }: SpendingQuery,
  ): Promise<AdminResult<SpendingPage>> {
    return this.discloseAccount(caller, targetUserId, {
      schema: spendingPageSchema,
      read: async (observedAt) => {
        const page = await this.figures.readSpendingPage(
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

  /** Usage's own account records only: no name, email or other identity is read. */
  async listUsageAccounts(
    caller: AdminCaller,
    query: UsageAccountsQuery,
  ): Promise<AdminResult<UsageAccounts>> {
    const allowed = this.permissions.checkUntargeted(
      caller,
      'account.usage.read',
    );
    if (!allowed.ok) {
      return allowed;
    }
    const parsed = usageAccountsQuerySchema.safeParse(query);
    if (!parsed.success) {
      return refused('invalid_request');
    }
    const read = await this.reads.readWhileGranted(
      caller,
      allowed.permission,
      () => this.figures.listAccounts(parsed.data.after ?? null),
    );
    if (!read.ok) {
      return read;
    }
    const response = toAccountPage(
      read.value,
      PAGE_SIZE,
      this.disclosures.observedAt(),
    );
    return this.disclosures.releaseAudited(
      caller,
      toListedEntries(
        allowed.grant,
        caller.actorId,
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
    const allowed = this.permissions.checkUntargeted(
      caller,
      'platform.freeze.set',
    );
    if (!allowed.ok) {
      return allowed;
    }
    const state = await this.reads.readWhileGranted(
      caller,
      allowed.permission,
      () => this.figures.readPlatformFreeze(),
    );
    if (!state.ok) {
      return state;
    }
    const response = platformFreezeSchema.parse({
      freeze: toFreeze(state.value),
      observedAt: this.disclosures.observedAt(),
    });
    return this.disclosures.releaseUnaudited(
      caller,
      [allowed.permission],
      response,
    );
  }

  /**
   * The read under a current grant, the audit row, then the session and grants again. A
   * failed read or an out-of-range figure throws: the answer is `unavailable`, never
   * partial totals.
   */
  private async discloseAccount<T>(
    caller: AdminCaller,
    targetUserId: string,
    { schema, read }: AccountRead<T>,
  ): Promise<AdminResult<T>> {
    const action = 'account.usage.read';
    const allowed = await this.permissions.checkExistingTarget(
      caller,
      action,
      targetUserId,
    );
    if (!allowed.ok) {
      return allowed;
    }
    const figures = await this.reads.readWhileGranted(
      caller,
      allowed.permission,
      () => read(this.disclosures.observedAt()),
    );
    if (!figures.ok) {
      return figures;
    }
    const response = schema.parse(figures.value);
    return this.disclosures.releaseAudited(
      caller,
      [toDisclosureEntry(allowed.grant, action, targetUserId, randomUUID())],
      [allowed.permission],
      response,
    );
  }
}
