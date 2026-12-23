import type { LimitRow } from '../counting/limit-count.rules.js';
import type { setLimitInput } from './limit.schema.js';
import {
  conflict,
  type Conflict,
  type DenyReason,
} from '../finance/refusal.rules.js';

/* Whether a change of one limit is made (USG-4, USG-61, USG-67), decided from what was read. */

/** A parsed change of either kind; a retirement has no amount. */
export type LimitChange = Omit<
  ReturnType<typeof setLimitInput.parse>,
  'amountMicrousd'
> & {
  readonly kind: 'set' | 'retire';
  readonly amountMicrousd: bigint | null;
};

type LimitIdentity = Pick<
  LimitRow,
  | 'mode'
  | 'accountId'
  | 'source'
  | 'provider'
  | 'item'
  | 'window'
  | 'durationMinutes'
>;

/** A change already recorded, with the limit it changed. */
export interface RecordedLimitChange {
  readonly limit: LimitIdentity;
  readonly change: Pick<
    LimitChange,
    'kind' | 'amountMicrousd' | 'operatorId' | 'reason'
  > & { readonly version: number };
}

/** The bound of USG-67 (REQUIREMENTS.md): active limits per mode for the platform and for each account. */
const MAX_ACTIVE_LIMITS = 32;

const identityOf = (l: LimitIdentity) =>
  JSON.stringify([
    l.mode,
    l.accountId,
    l.source,
    l.provider,
    l.item,
    l.window,
    l.durationMinutes,
  ]);

/** USG-4 replay: the earlier answer to this change identity, if it was used. */
export function replayedLimitChange(
  earlier: RecordedLimitChange | undefined,
  change: LimitChange,
):
  | { readonly status: 'existing'; readonly version: number }
  | Conflict
  | undefined {
  if (earlier === undefined) {
    return undefined;
  }
  const same =
    identityOf(earlier.limit) === identityOf({ ...change, ...change.scope }) &&
    earlier.change.kind === change.kind &&
    earlier.change.amountMicrousd === change.amountMicrousd &&
    earlier.change.version === (change.expectedVersion ?? 0) + 1 &&
    earlier.change.operatorId === change.operatorId &&
    earlier.change.reason === change.reason;
  return same
    ? { status: 'existing', version: earlier.change.version }
    : conflict;
}

type CurrentLimit = Pick<LimitRow, 'version' | 'retiredAt'> | undefined;

const isActive = (current: CurrentLimit): boolean =>
  current?.retiredAt === null;

/** The caller named a version other than the limit's current one, or retires a retired limit. */
const isStale = (change: LimitChange, current: CurrentLimit): boolean =>
  (current?.version ?? null) !== change.expectedVersion ||
  (change.kind === 'retire' && !isActive(current));

/** Why a new change is not made, if it is not. */
export function limitChangeRefusal(
  change: LimitChange,
  facts: {
    /** Whether the account it names exists; true for the platform. */
    readonly payerExists: boolean;
    /** The limit the change names; undefined while it does not exist. */
    readonly current: CurrentLimit;
    /** The payer's active limits in the change's mode. */
    readonly activeLimits: number;
  },
): DenyReason | undefined {
  const { payerExists, current, activeLimits } = facts;
  if (!payerExists) {
    return 'account_missing';
  }
  if (isStale(change, current)) {
    return 'version_mismatch';
  }
  const activates = change.kind === 'set' && !isActive(current);
  return activates && activeLimits >= MAX_ACTIVE_LIMITS
    ? 'limit_bound'
    : undefined;
}
