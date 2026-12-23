import type { Db } from '@offscreen/db';
import type {
  AdministrationServices,
  Mode,
} from '@offscreen/usage/administration';
import type { UsageScope } from '../admin.schema.js';
import { toFreeze, toLimit, toScope } from './usage-figures.mapper.js';

/** Scopes shown in one page of spending, and accounts shown in one page of the list. */
export const PAGE_SIZE = 50;

/** Usage's figures, read through the allowance login. Every read throws on any failure. */
export class UsageFiguresService {
  constructor(
    private readonly usageDb: Db,
    private readonly usage: AdministrationServices,
  ) {}

  /** Both modes of the user's Usage account, or missingAccount. */
  async readBothModes(userId: string, observedAt: string): Promise<unknown> {
    const scripted = await this.readMode(userId, 'scripted');
    const live = await this.readMode(userId, 'live');
    const platformFreeze = toFreeze(await this.readPlatformFreeze());
    if (!scripted || !live) {
      return { status: 'missingAccount', platformFreeze, observedAt };
    }
    return {
      status: 'account',
      accountId: live.accountId,
      accountFreeze: toFreeze(live.freeze),
      platformFreeze,
      observedAt,
      modes: { scripted: scripted.mode, live: live.mode },
    };
  }

  /**
   * One page of the account's spending by scope after `after`, or account_missing. Usage is
   * asked for one scope more than the page, so `next` is set only when another page exists.
   * Throws when Usage refuses.
   */
  async readSpendingPage(userId: string, mode: Mode, after: UsageScope | null) {
    const page = await this.usage.accountSpending.readAccountSpending(
      this.usageDb,
      { userId, mode, after, limit: PAGE_SIZE + 1 },
    );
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
        scope: toScope(spent),
        settledMicrousd: spent.settledMicrousd.toString(),
        heldMicrousd: spent.heldMicrousd.toString(),
      })),
      next: page.scopes.length > PAGE_SIZE && last ? toScope(last) : null,
    };
  }

  readPlatformFreeze() {
    return this.usage.freezes.readPlatformFreeze(this.usageDb);
  }

  /** One account more than a page, to tell whether another page exists. */
  listAccounts(after: string | null) {
    return this.usage.accountList.listUsageAccounts(this.usageDb, {
      after,
      limit: PAGE_SIZE + 1,
    });
  }

  private async readMode(userId: string, mode: Mode) {
    const usage = await this.usage.accountUsage.readAccountUsage(this.usageDb, {
      userId,
      mode,
    });
    const spending = await this.readSpendingPage(userId, mode, null);
    if (usage.status === 'account_missing' || spending.status !== 'page') {
      return undefined;
    }
    const { scopes, next } = spending;
    return {
      accountId: usage.accountId,
      freeze: usage.freeze,
      mode: {
        limits: usage.limits.map(toLimit),
        provisionalMicrousd: usage.provisionalMicrousd.toString(),
        spending: { scopes, next },
      },
    };
  }
}
