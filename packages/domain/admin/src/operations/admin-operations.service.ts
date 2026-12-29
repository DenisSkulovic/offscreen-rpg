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

/**
 * Room for the pages that a few operators open at once. Freeze requests and `me` are counted
 * apart, so that no other request takes the place of one (AD-30).
 */
const MAX_ACTIVE_REQUESTS = 16;
/** As long as a browser waits for a read: after that nobody is waiting for the answer. */
const MAX_TURN_WAIT_MS = 10_000;

/**
 * Everything the API may ask of local administration: a bounded number of requests, the rest
 * refused. Reads of figures and allowance changes take turns, so that of the two connections
 * of the allowance login one is always left for a freeze. Expected refusals are returned, not
 * thrown. Only failures before any change was attempted reach the catch: a change answers its own
 * once Usage may have written.
 */
export class AdminOperationsService {
  private readonly active = new Set<Promise<unknown>>();
  private readonly activeFreezes = new Set<Promise<unknown>>();
  private readonly activeSelfReads = new Set<Promise<unknown>>();
  /** Ends when the latest request that took a turn has ended. */
  private turn: Promise<unknown> = Promise.resolve();
  private stopped = false;

  constructor(
    private readonly reading: AccountReadingService,
    private readonly controls: SpendingControlService,
    private readonly log: FailureLog,
    /** Milliseconds that only go forwards. */
    private readonly clock: () => number,
  ) {}

  me(caller: AdminCaller) {
    // Apart: every page asks it first, and it takes no connection of the allowance login.
    return this.admit(
      'me',
      () => this.reading.describeCaller(caller),
      this.activeSelfReads,
    );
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
    return this.admitInTurn('read-usage', () =>
      this.reading.readUsage(caller, targetUserId),
    );
  }

  readSpending(
    caller: AdminCaller,
    targetUserId: string,
    query: SpendingQuery,
  ) {
    return this.admitInTurn('read-spending', () =>
      this.reading.readSpending(caller, targetUserId, query),
    );
  }

  setAllowance(caller: AdminCaller, command: SetAllowanceCommand) {
    return this.admitInTurn('set-allowance', () =>
      this.controls.setAllowance(caller, command),
    );
  }

  listUsageAccounts(caller: AdminCaller, query: UsageAccountsQuery) {
    return this.admitInTurn('list-usage-accounts', () =>
      this.reading.listUsageAccounts(caller, query),
    );
  }

  readPlatformFreeze(caller: AdminCaller) {
    return this.admitFreeze('read-freeze', () =>
      this.reading.readPlatformFreeze(caller),
    );
  }

  readFreeze(caller: AdminCaller, targetUserId: string) {
    return this.admitFreeze('read-account-freeze', () =>
      this.reading.readFreeze(caller, targetUserId),
    );
  }

  setFreeze(caller: AdminCaller, command: SetFreezeCommand) {
    return this.admitFreeze('set-freeze', () =>
      this.controls.setFreeze(caller, command),
    );
  }

  setPlatformFreeze(caller: AdminCaller, command: SetPlatformFreezeCommand) {
    return this.admitFreeze('set-platform-freeze', () =>
      this.controls.setPlatformFreeze(caller, command),
    );
  }

  /** For shutdown: refuse new requests, then await `settled()`. */
  stopAdmission(): void {
    this.stopped = true;
  }

  async settled(): Promise<void> {
    await Promise.allSettled([
      ...this.active,
      ...this.activeFreezes,
      ...this.activeSelfReads,
    ]);
  }

  /** Waits for the requests that took a turn before this one, but not for ever (AD-74). */
  private admitInTurn<T>(
    operation: string,
    work: () => Promise<AdminResult<T>>,
  ): Promise<AdminResult<T>> {
    return this.admit(operation, () => {
      const arrived = this.clock();
      const running = this.turn.then(() =>
        this.clock() - arrived > MAX_TURN_WAIT_MS
          ? refused('unavailable')
          : work(),
      );
      this.turn = running.catch(() => undefined);
      return running;
    });
  }

  private admitFreeze<T>(
    operation: string,
    work: () => Promise<AdminResult<T>>,
  ): Promise<AdminResult<T>> {
    return this.admit(operation, work, this.activeFreezes);
  }

  private admit<T>(
    operation: string,
    work: () => Promise<AdminResult<T>>,
    admitted = this.active,
  ): Promise<AdminResult<T>> {
    if (this.stopped || admitted.size >= MAX_ACTIVE_REQUESTS) {
      return Promise.resolve(refused('unavailable'));
    }
    const running: Promise<AdminResult<T>> = work()
      .catch((error: unknown) => {
        this.log.reportThrown(operation, error);
        return refused('unavailable');
      })
      .finally(() => admitted.delete(running));
    admitted.add(running);
    return running;
  }
}
