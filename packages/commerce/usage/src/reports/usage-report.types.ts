import type { FreezeState } from '../allowance/accounts/account.rules.js';
import type {
  AttemptState,
  ClosingOutcome,
  CostBasis,
} from '../db/tables/column.table.js';
import type { WINDOWS } from '../db/tables/index.js';
import type { Refusal } from '../transaction/refusal.rules.js';
import type { Mode } from '../input/input-value.schema.js';
import type { Scope } from '../allowance/meters/meter.rules.js';

/** A listed account's totals in one mode (USG-226). */
export interface ModeTotals {
  /** The lifetime limit over all spending, or none. */
  readonly allowanceMicrousd: bigint | null;
  readonly spentMicrousd: bigint;
  /** What of it is an estimate that may still be corrected. */
  readonly provisionalMicrousd: bigint;
}

/** A place in the list of accounts: what one spent today and whose it is (USG-71). */
export interface AccountPosition {
  readonly spentTodayMicrousd: bigint;
  readonly userId: string;
}

/** A paying account in the operator's list (USG-225). */
export interface ListedAccount {
  readonly userId: string;
  readonly createdAt: string;
  readonly frozen: boolean;
  /** Settled in `live` mode, of the current UTC day (USG-297). */
  readonly spentTodayMicrousd: bigint;
  readonly modes: Readonly<Record<Mode, ModeTotals>>;
}

/** An active limit and what it has spent now (USG-295). */
export interface LimitUsage {
  /** The account the limit belongs to; none for the platform's. */
  readonly accountId: string | null;
  readonly scope: Scope;
  readonly window: (typeof WINDOWS)[number];
  /** Whole minutes of an `elapsed` window; null for every other window. */
  readonly durationMinutes: number | null;
  readonly limitMicrousd: bigint;
  readonly version: number;
  /** The current period; none for `lifetime`, and none for an elapsed limit with no current window. */
  readonly periodStart: string | null;
  readonly periodEnd: string | null;
  /** What the limit has spent: the settled money of its current window. */
  readonly settledMicrousd: bigint;
  /** The amount less what is spent (USG-216). */
  readonly remainingMicrousd: bigint;
}

/** An account's own latest freeze change, if any; the platform's is `findPlatformFreeze`'s. */
export type AccountFreeze =
  | { readonly kind: 'account_missing' }
  | {
      readonly kind: 'account';
      readonly accountId: string;
      readonly freeze: FreezeState | undefined;
    };

/** What `readAccountUsage` answers (USG-36). */
export type AccountUsage =
  | { readonly kind: 'account_missing' }
  | {
      readonly kind: 'account';
      readonly accountId: string;
      readonly mode: Mode;
      /** What of the account's settled money is an estimate that may still be corrected. */
      readonly provisionalMicrousd: bigint;
      /** The account's limits, then the platform's, in this mode. */
      readonly limits: readonly LimitUsage[];
    };

/** A scope's settled money (USG-296). */
export interface ScopeSpending extends Scope {
  readonly settledMicrousd: bigint;
}

/** What `readAccountSpending` answers (USG-65). */
export type AccountSpending =
  | { readonly kind: 'account_missing' }
  | { readonly kind: 'page'; readonly scopes: readonly ScopeSpending[] }
  | Refusal;

/** An attempt of a read operation (USG-210). */
export interface AttemptView {
  readonly attemptId: string;
  readonly attemptKey: string;
  readonly source: string;
  readonly provider: string;
  readonly item: string;
  /** The upstream execution host, when it was known before dispatch. */
  readonly host: string | null;
  readonly state: AttemptState;
  readonly amountMicrousd: bigint;
  readonly effectId: string | null;
  /** The provider's exact USD cost, once settled. */
  readonly costUsd: string | null;
  readonly costMicrousd: bigint | null;
  /** Whether the provider stated the cost or the caller estimated it, once settled. */
  readonly costBasis: CostBasis | null;
  readonly measurements: Readonly<Record<string, number>> | null;
  /** Who booked the cost: `runtime`, or the operator who resolved it in an earlier version. */
  readonly settledBy: string | null;
  /** When the call was authorized; none if it never was. */
  readonly authorizedAt: string | null;
  /** When it settled or was released; none while it is open. */
  readonly endedAt: string | null;
}

/** What one route of a read operation may spend and has spent. */
export interface AllocationView {
  readonly source: string;
  readonly provider: string;
  readonly item: string;
  readonly capMicrousd: bigint;
  readonly settledMicrousd: bigint;
  readonly reservedMicrousd: bigint;
}

/** One operation with its attempts and its totals (USG-35, USG-211). */
export interface OperationView {
  readonly operationId: string;
  readonly taskKey: string;
  readonly mode: Mode;
  readonly accountId: string;
  readonly actorId: string;
  readonly purpose: string;
  readonly subjectId: string | null;
  readonly execution: string | null;
  readonly capMicrousd: bigint;
  readonly maxAttempts: number;
  readonly deadline: string;
  readonly openedAt: string;
  readonly closedAt: string | null;
  readonly outcome: ClosingOutcome | null;
  /** The exact sum of the settled costs, plain decimal USD. */
  readonly settledUsd: string;
  /** Sums over the operation's allocations. */
  readonly settledMicrousd: bigint;
  readonly reservedMicrousd: bigint;
  readonly unreservedMicrousd: bigint;
  readonly heldMicrousd: bigint;
  /** The routes the cap was split into, in route order. */
  readonly allocations: readonly AllocationView[];
  /** In attempt creation order. */
  readonly attempts: readonly AttemptView[];
}
