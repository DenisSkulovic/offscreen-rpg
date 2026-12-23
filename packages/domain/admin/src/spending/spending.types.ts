import type { Tx } from '@offscreen/db';
import type {
  FinanceLock,
  FinanceResult,
} from '@offscreen/usage/administration';
import type {
  SetAllowance,
  SetFreeze,
  SetPlatformFreeze,
} from '../schemas/index.js';
import type { GrantedAction } from '../access/access.rules.js';
import type { AdminRefusalCode } from '../access/admin-result.types.js';

export type SetAllowanceCommand = SetAllowance &
  Readonly<{ targetUserId: string; commandId: string }>;
export type SetFreezeCommand = SetFreeze &
  Readonly<{ targetUserId: string; commandId: string }>;
export type SetPlatformFreezeCommand = SetPlatformFreeze &
  Readonly<{ commandId: string }>;

/** One freeze change: the account, or none for the platform, and what to set. */
export interface FreezeChange {
  readonly target: { userId: string; accountId: string } | null;
  readonly commandId: string;
  readonly body: SetPlatformFreeze;
}

/** What Usage's change methods answer. */
export type UsageAnswer =
  | {
      readonly status: 'set' | 'existing' | 'retired';
      readonly version: number;
    }
  | { readonly status: 'denied'; readonly reason: string }
  | { readonly status: 'conflict' };

/** What Usage's transaction answers around that. */
export type Written = FinanceResult<UsageAnswer>;

export interface Receipt {
  readonly status: 'applied' | 'sameCommand';
  readonly version: string;
}

/** What each refusal of a change means to the operator. */
export interface ChangeRefusals {
  /** Per Usage refusal; Usage wrote nothing for any of them. */
  readonly refusals: ReadonlyMap<string, AdminRefusalCode>;
  readonly conflictCode: AdminRefusalCode;
}

export interface UsageChange extends ChangeRefusals {
  /** The user whose account changes, or none for the platform. */
  readonly targetUserId: string | null;
  /** The account the command names; none for the platform or a user who has none yet. */
  readonly accountId: string | null;
  readonly action: GrantedAction;
  readonly commandId: string;
  /** The failing step's name in the log. */
  readonly step: string;
  readonly write: (tx: Tx, fin: FinanceLock) => Promise<UsageAnswer>;
}
