import type { Tx } from '@offscreen/db';
import type {
  AdministrationServices,
  FinanceLock,
} from '@offscreen/usage/administration';
import {
  lowercaseUuidSchema,
  setAllowanceSchema,
  setFreezeSchema,
  setPlatformFreezeSchema,
  type AllowanceReceipt,
  type FreezeReceipt,
  type SetAllowance,
  type SetFreeze,
  type SetPlatformFreeze,
} from '../admin.schema.js';
import { refused } from '../authorizing/admin-result.mapper.js';
import type {
  AdminCaller,
  AdminRefusalCode,
  AdminResult,
} from '../authorizing/admin-result.types.js';
import type { UsageAnswer } from './change.types.js';
import type { UsageChangeService } from './usage-change.service.js';

export type SetAllowanceCommand = SetAllowance &
  Readonly<{ targetUserId: string; commandId: string }>;
export type SetFreezeCommand = SetFreeze &
  Readonly<{ targetUserId: string; commandId: string }>;
export type SetPlatformFreezeCommand = SetPlatformFreeze &
  Readonly<{ commandId: string }>;

const ALLOWANCE_REFUSALS = new Map<string, AdminRefusalCode>([
  ['version_mismatch', 'allowance_revision_mismatch'],
  ['account_missing', 'allowance_unavailable'],
  ['invalid_input', 'invalid_request'],
  ['busy', 'unavailable'],
  ['transaction_failed', 'unavailable'],
]);
const FREEZE_REFUSALS = new Map<string, AdminRefusalCode>([
  ['version_mismatch', 'freeze_revision_mismatch'],
  ['account_missing', 'not_available'],
  ['invalid_input', 'invalid_request'],
  ['busy', 'unavailable'],
  ['transaction_failed', 'unavailable'],
]);

/** One freeze change: the account, or none for the platform, and what to set. */
interface FreezeInput {
  readonly target: { userId: string; accountId: string } | null;
  readonly commandId: string;
  readonly body: SetPlatformFreeze;
}

/*
 * The operator's controls on spending: one account's lifetime limit in one mode (creating
 * the account with its first one), and the freeze of one account or the platform.
 */
export class SpendingControlService {
  constructor(
    private readonly changes: UsageChangeService,
    private readonly usage: AdministrationServices,
  ) {}

  setAllowance(
    caller: AdminCaller,
    command: SetAllowanceCommand,
  ): Promise<AdminResult<AllowanceReceipt>> {
    const { targetUserId, commandId, ...change } = command;
    const body = setAllowanceSchema.safeParse(change);
    if (!body.success || !lowercaseUuidSchema.safeParse(commandId).success) {
      return Promise.resolve(refused('invalid_request'));
    }
    const valid = { ...body.data, targetUserId, commandId };
    return this.changes.apply(caller, {
      targetUserId,
      accountId: body.data.accountId,
      action: 'account.allowance.set',
      commandId,
      step: 'allowance-write',
      refusals: ALLOWANCE_REFUSALS,
      conflictCode: 'allowance_command_conflict',
      write: (tx, fin) => this.writeLimit(tx, fin, caller.actorId, valid),
    });
  }

  setFreeze(
    caller: AdminCaller,
    { targetUserId, commandId, ...command }: SetFreezeCommand,
  ): Promise<AdminResult<FreezeReceipt>> {
    const parsed = setFreezeSchema.safeParse(command);
    if (!parsed.success || !lowercaseUuidSchema.safeParse(commandId).success) {
      return Promise.resolve(refused('invalid_request'));
    }
    const { accountId, ...body } = parsed.data;
    const target = { userId: targetUserId, accountId };
    return this.changeFreeze(caller, { target, commandId, body });
  }

  setPlatformFreeze(
    caller: AdminCaller,
    { commandId, ...command }: SetPlatformFreezeCommand,
  ): Promise<AdminResult<FreezeReceipt>> {
    const parsed = setPlatformFreezeSchema.safeParse(command);
    if (!parsed.success || !lowercaseUuidSchema.safeParse(commandId).success) {
      return Promise.resolve(refused('invalid_request'));
    }
    const input = { target: null, commandId, body: parsed.data };
    return this.changeFreeze(caller, input);
  }

  private changeFreeze(
    caller: AdminCaller,
    { target, commandId, body }: FreezeInput,
  ): Promise<AdminResult<FreezeReceipt>> {
    return this.changes.apply(caller, {
      targetUserId: target?.userId ?? null,
      accountId: target?.accountId ?? null,
      action: target ? 'account.allowance.set' : 'platform.freeze.set',
      commandId,
      step: 'freeze-write',
      refusals: FREEZE_REFUSALS,
      conflictCode: 'freeze_command_conflict',
      write: (tx, fin) =>
        this.usage.freezes.setFreeze(tx, fin, {
          changeId: commandId,
          accountId: target?.accountId ?? null,
          frozen: body.frozen,
          expectedVersion:
            body.expectedVersion === null ? null : Number(body.expectedVersion),
          operatorId: caller.actorId,
          reason: body.reason,
        }),
    });
  }

  /** The account, created in this transaction when the command names none, then its limit. */
  private async writeLimit(
    tx: Tx,
    fin: FinanceLock,
    actorId: string,
    { targetUserId, commandId, ...body }: SetAllowanceCommand,
  ): Promise<UsageAnswer> {
    let { accountId } = body;
    if (accountId === null) {
      const account = await this.usage.accounts.createAccount(
        tx,
        fin,
        targetUserId,
      );
      if (account.status !== 'account') {
        return account;
      }
      accountId = account.accountId;
    }
    return this.usage.limits.setLimit(tx, fin, {
      changeId: commandId,
      mode: body.mode,
      accountId,
      window: 'lifetime',
      amountMicrousd: BigInt(body.limitMicrousd),
      expectedVersion:
        body.expectedVersion === null ? null : Number(body.expectedVersion),
      operatorId: actorId,
      reason: body.reason,
    });
  }
}
