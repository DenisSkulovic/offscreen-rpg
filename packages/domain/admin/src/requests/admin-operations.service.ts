import type { SpendingQuery, UsageAccountsQuery } from '../admin.schema.js';
import type { AccountsService } from '../accounts/accounts.service.js';
import type { AdminCaller } from '../authorizing/admin-result.types.js';
import type {
  SetAllowanceCommand,
  SetFreezeCommand,
  SetPlatformFreezeCommand,
  SpendingControlService,
} from '../changing-usage/spending-control.service.js';
import type { UsageReadingService } from '../reading-usage/usage-reading.service.js';
import type { RequestGateService } from './request-gate.service.js';

/**
 * Everything the API may ask of local administration, each through the request gate.
 * Expected refusals are returned, not thrown.
 */
export class AdminOperationsService {
  constructor(
    private readonly gate: RequestGateService,
    private readonly accounts: AccountsService,
    private readonly reading: UsageReadingService,
    private readonly controls: SpendingControlService,
  ) {}

  me(caller: AdminCaller) {
    return this.gate.admit('me', () => this.accounts.describeCaller(caller));
  }

  listAccounts(caller: AdminCaller) {
    return this.gate.admit('list-accounts', () =>
      this.accounts.listAccounts(caller),
    );
  }

  readAccount(caller: AdminCaller, targetUserId: string) {
    return this.gate.admit('read-account', () =>
      this.accounts.readAccount(caller, targetUserId),
    );
  }

  readUsage(caller: AdminCaller, targetUserId: string) {
    return this.gate.admit('read-usage', () =>
      this.reading.readUsage(caller, targetUserId),
    );
  }

  readSpending(
    caller: AdminCaller,
    targetUserId: string,
    query: SpendingQuery,
  ) {
    return this.gate.admit('read-spending', () =>
      this.reading.readSpending(caller, targetUserId, query),
    );
  }

  setAllowance(caller: AdminCaller, command: SetAllowanceCommand) {
    return this.gate.admit('set-allowance', () =>
      this.controls.setAllowance(caller, command),
    );
  }

  listUsageAccounts(caller: AdminCaller, query: UsageAccountsQuery) {
    return this.gate.admit('list-usage-accounts', () =>
      this.reading.listUsageAccounts(caller, query),
    );
  }

  readPlatformFreeze(caller: AdminCaller) {
    return this.gate.admit('read-freeze', () =>
      this.reading.readPlatformFreeze(caller),
    );
  }

  setFreeze(caller: AdminCaller, command: SetFreezeCommand) {
    return this.gate.admit('set-freeze', () =>
      this.controls.setFreeze(caller, command),
    );
  }

  setPlatformFreeze(caller: AdminCaller, command: SetPlatformFreezeCommand) {
    return this.gate.admit('set-platform-freeze', () =>
      this.controls.setPlatformFreeze(caller, command),
    );
  }

  /** For shutdown: refuse new requests, then await `settled()`. */
  stopAdmission(): void {
    this.gate.stopAdmission();
  }

  settled(): Promise<void> {
    return this.gate.settled();
  }
}
