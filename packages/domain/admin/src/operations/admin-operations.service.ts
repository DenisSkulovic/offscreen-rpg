import type { SpendingQuery, UsageAccountsQuery } from '../schemas/index.js';
import { refused } from '../access/admin-result.mapper.js';
import type { AdminCaller, AdminResult } from '../access/admin-result.types.js';
import type { FailureLog } from '../failures/failure-log.client.js';
import type { AccountReadingService } from '../reading/account-reading.service.js';
import type { SpendingControlService } from '../spending/spending-control.service.js';
import type {
  SetAllowanceCommand,
  SetFreezeCommand,
  SetPlatformFreezeCommand,
} from '../spending/spending.types.js';

/** Further requests are refused at once; nothing waits in a queue. */
const MAX_ACTIVE_REQUESTS = 4;

/**
 * Everything the API may ask of local administration: at most four requests at once, the
 * rest refused, never queued. Expected refusals are returned, not thrown. Only failures
 * before any change was attempted reach the catch: a change answers its own once Usage may
 * have written.
 */
export class AdminOperationsService {
  private readonly active = new Set<Promise<unknown>>();
  private stopped = false;

  constructor(
    private readonly reading: AccountReadingService,
    private readonly controls: SpendingControlService,
    private readonly log: FailureLog,
  ) {}

  me(caller: AdminCaller) {
    return this.admit('me', () => this.reading.describeCaller(caller));
  }

  listAccounts(caller: AdminCaller) {
    return this.admit('list-accounts', () => this.reading.listAccounts(caller));
  }

  readAccount(caller: AdminCaller, targetUserId: string) {
    return this.admit('read-account', () =>
      this.reading.readAccount(caller, targetUserId),
    );
  }

  readUsage(caller: AdminCaller, targetUserId: string) {
    return this.admit('read-usage', () =>
      this.reading.readUsage(caller, targetUserId),
    );
  }

  readSpending(
    caller: AdminCaller,
    targetUserId: string,
    query: SpendingQuery,
  ) {
    return this.admit('read-spending', () =>
      this.reading.readSpending(caller, targetUserId, query),
    );
  }

  setAllowance(caller: AdminCaller, command: SetAllowanceCommand) {
    return this.admit('set-allowance', () =>
      this.controls.setAllowance(caller, command),
    );
  }

  listUsageAccounts(caller: AdminCaller, query: UsageAccountsQuery) {
    return this.admit('list-usage-accounts', () =>
      this.reading.listUsageAccounts(caller, query),
    );
  }

  readPlatformFreeze(caller: AdminCaller) {
    return this.admit('read-freeze', () =>
      this.reading.readPlatformFreeze(caller),
    );
  }

  readFreeze(caller: AdminCaller, targetUserId: string) {
    return this.admit('read-account-freeze', () =>
      this.reading.readFreeze(caller, targetUserId),
    );
  }

  setFreeze(caller: AdminCaller, command: SetFreezeCommand) {
    return this.admit('set-freeze', () =>
      this.controls.setFreeze(caller, command),
    );
  }

  setPlatformFreeze(caller: AdminCaller, command: SetPlatformFreezeCommand) {
    return this.admit('set-platform-freeze', () =>
      this.controls.setPlatformFreeze(caller, command),
    );
  }

  /** For shutdown: refuse new requests, then await `settled()`. */
  stopAdmission(): void {
    this.stopped = true;
  }

  async settled(): Promise<void> {
    await Promise.allSettled([...this.active]);
  }

  private admit<T>(
    operation: string,
    work: () => Promise<AdminResult<T>>,
  ): Promise<AdminResult<T>> {
    if (this.stopped || this.active.size >= MAX_ACTIVE_REQUESTS) {
      return Promise.resolve(refused('unavailable'));
    }
    const running: Promise<AdminResult<T>> = work()
      .catch((error: unknown) => {
        this.log.reportThrown(operation, error);
        return refused('unavailable');
      })
      .finally(() => this.active.delete(running));
    this.active.add(running);
    return running;
  }
}
