import type { Tx } from '@offscreen/db';
import type { FinanceLock } from '@offscreen/usage/administration';
import type { AllowanceReceipt, FreezeReceipt } from '../schemas/index.js';
import type { Permission } from '../access/access.rules.js';
import type { AccessService } from '../access/access.service.js';
import { refused } from '../access/admin-result.mapper.js';
import type { AdminCaller, AdminResult } from '../access/admin-result.types.js';
import type { FailureLog } from '../failures/failure-log.client.js';
import { inStep } from '../failures/failures.mapper.js';
import type { UsageClient } from '../usage/usage.client.js';
import { GrantExpired, Rejected } from './spending.errors.js';
import { toFreezeInput, toLimitInput } from './spending.mapper.js';
import {
  ALLOWANCE_REFUSALS,
  decideChangeResult,
  findFailureCode,
  FREEZE_REFUSALS,
  parseAllowanceCommand,
  parseFreezeCommand,
  parsePlatformFreezeCommand,
} from './spending.rules.js';
import type {
  FreezeChange,
  Receipt,
  SetAllowanceCommand,
  SetFreezeCommand,
  SetPlatformFreezeCommand,
  UsageAnswer,
  UsageChange,
  Written,
} from './spending.types.js';

interface Admitted {
  readonly permission: Permission;
  readonly permissions: readonly Permission[];
}

/*
 * The operator's controls on spending: one account's lifetime limit in one mode (creating
 * the account with its first one), and the freeze of one account or the platform. Before
 * Usage is called, a refusal means nothing was saved. Once Usage may have written, no answer
 * may say that: anything unexpected from then on is `outcome_unknown`.
 */
export class SpendingControlService {
  constructor(
    private readonly access: AccessService,
    private readonly usage: UsageClient,
    private readonly log: FailureLog,
  ) {}

  setAllowance(
    caller: AdminCaller,
    command: SetAllowanceCommand,
  ): Promise<AdminResult<AllowanceReceipt>> {
    const valid = parseAllowanceCommand(command);
    if (!valid) {
      return Promise.resolve(refused('invalid_request'));
    }
    return this.applyChange(caller, {
      targetUserId: valid.targetUserId,
      accountId: valid.accountId,
      action: 'account.allowance.set',
      commandId: valid.commandId,
      step: 'allowance-write',
      refusals: ALLOWANCE_REFUSALS,
      conflictCode: 'allowance_command_conflict',
      write: (tx, fin) => this.writeLimit(tx, fin, caller.actorId, valid),
    });
  }

  setFreeze(
    caller: AdminCaller,
    command: SetFreezeCommand,
  ): Promise<AdminResult<FreezeReceipt>> {
    return this.changeFreeze(caller, parseFreezeCommand(command));
  }

  setPlatformFreeze(
    caller: AdminCaller,
    command: SetPlatformFreezeCommand,
  ): Promise<AdminResult<FreezeReceipt>> {
    return this.changeFreeze(caller, parsePlatformFreezeCommand(command));
  }

  private changeFreeze(
    caller: AdminCaller,
    change: FreezeChange | undefined,
  ): Promise<AdminResult<FreezeReceipt>> {
    if (!change) {
      return Promise.resolve(refused('invalid_request'));
    }
    const { target, commandId } = change;
    return this.applyChange(caller, {
      targetUserId: target?.userId ?? null,
      accountId: target?.accountId ?? null,
      action: target ? 'account.allowance.set' : 'platform.freeze.set',
      commandId,
      step: 'freeze-write',
      refusals: FREEZE_REFUSALS,
      conflictCode: 'freeze_command_conflict',
      write: (tx, fin) =>
        this.usage.setFreeze(tx, fin, toFreezeInput(change, caller.actorId)),
    });
  }

  private async applyChange(
    caller: AdminCaller,
    change: UsageChange,
  ): Promise<AdminResult<Receipt>> {
    const admitted = await this.access.admitChange(caller, change);
    if (!admitted.ok) {
      return admitted;
    }
    // Still before Usage is called: a refusal or failure here saved nothing.
    if (!(await this.namesTheirAccount(change))) {
      return decideChangeResult(change, {
        status: 'denied',
        reason: 'account_missing',
      });
    }
    try {
      return await this.writeAndAnswer(caller, change, admitted);
    } catch (error) {
      // Never the caller's "nothing was saved": the change may be in Usage's ledger.
      this.log.report(change.step, error);
      return refused('outcome_unknown');
    }
  }

  /** A named account must be the target user's own: accounts are never deleted or moved. */
  private async namesTheirAccount({
    targetUserId,
    accountId,
  }: UsageChange): Promise<boolean> {
    if (targetUserId === null || accountId === null) {
      return true;
    }
    const account = await inStep(
      'account-lookup',
      this.usage.readAccountUsage(targetUserId, 'live'),
    );
    return account.status === 'account' && account.accountId === accountId;
  }

  /** Usage's write and the receipt's release. Usage may have saved the change. */
  private async writeAndAnswer(
    caller: AdminCaller,
    change: UsageChange,
    admitted: Admitted,
  ): Promise<AdminResult<Receipt>> {
    let written: Written;
    try {
      written = await this.writeUnderGrant(caller, change, admitted.permission);
    } catch (error) {
      if (error instanceof GrantExpired) {
        // Rolled back before commit: nothing was saved.
        return refused('not_available');
      }
      this.log.report(change.step, error);
      return this.releaseReceipt(caller, change, admitted, {
        status: 'commitUnknown',
      });
    }
    const failureCode = findFailureCode(written);
    if (failureCode !== undefined) {
      this.log.report(change.step, { code: failureCode });
    }
    return this.releaseReceipt(caller, change, admitted, written);
  }

  /**
   * Usage's write, with the grants checked by the database clock before the change and again
   * right before commit. An expired grant, and any answer that saved nothing, rolls back.
   */
  private async writeUnderGrant(
    caller: AdminCaller,
    change: UsageChange,
    permission: Permission,
  ): Promise<Written> {
    try {
      return await this.usage.transact(async (tx, fin) => {
        await this.requireCurrentGrant(tx, caller, permission);
        const answer = await change.write(tx, fin);
        await this.requireCurrentGrant(tx, caller, permission);
        if (answer.status !== 'set' && answer.status !== 'existing') {
          throw new Rejected(answer);
        }
        return answer;
      });
    } catch (error) {
      if (error instanceof Rejected) {
        return { status: 'committed', value: error.answer };
      }
      throw error;
    }
  }

  private async requireCurrentGrant(
    tx: Tx,
    caller: AdminCaller,
    permission: Permission,
  ): Promise<void> {
    if (
      !(await this.access.isCurrentAtDatabase(caller.actorId, permission, tx))
    ) {
      throw new GrantExpired();
    }
  }

  private async releaseReceipt(
    caller: AdminCaller,
    change: UsageChange,
    { permissions }: Admitted,
    written: Written,
  ): Promise<AdminResult<Receipt>> {
    const refusal = await this.access.whyNoLongerAllowed(caller, permissions);
    if (refusal === 'unauthenticated' || refusal === 'web_owner_changed') {
      return refused(refusal);
    }
    return refusal
      ? refused('outcome_unknown')
      : decideChangeResult(change, written);
  }

  /** The account, created in this transaction when the command names none, then its limit. */
  private async writeLimit(
    tx: Tx,
    fin: FinanceLock,
    actorId: string,
    command: SetAllowanceCommand,
  ): Promise<UsageAnswer> {
    let { accountId } = command;
    if (accountId === null) {
      const account = await this.usage.createAccount(
        tx,
        fin,
        command.targetUserId,
      );
      if (account.status !== 'account') {
        return account;
      }
      accountId = account.accountId;
    }
    return this.usage.setLimit(
      tx,
      fin,
      toLimitInput(command, accountId, actorId),
    );
  }
}
