import type { FreezeChange, SetAllowanceCommand } from './spending.types.js';

const toVersion = (version: string | null) =>
  version === null ? null : Number(version);

/** The account's lifetime limit, as Usage is asked to set it. */
export const toLimitInput = (
  command: SetAllowanceCommand,
  accountId: string,
  operatorId: string,
) => ({
  changeId: command.commandId,
  mode: command.mode,
  accountId,
  window: 'lifetime' as const,
  amountMicrousd: BigInt(command.limitMicrousd),
  expectedVersion: toVersion(command.expectedVersion),
  operatorId,
  reason: command.reason,
});

/** The freeze of one account, or with no account of the platform. */
export const toFreezeInput = (
  { target, commandId, body }: FreezeChange,
  operatorId: string,
) => ({
  changeId: commandId,
  accountId: target?.accountId ?? null,
  frozen: body.frozen,
  expectedVersion: toVersion(body.expectedVersion),
  operatorId,
  reason: body.reason,
});
