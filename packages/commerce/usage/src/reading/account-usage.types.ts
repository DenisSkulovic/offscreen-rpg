import type { WINDOWS } from '../db/tables/index.js';
import type { Refusal } from '../finance/refusal.types.js';
import type { FreezeState } from '../accounts/account.types.js';
import type { Scope } from '../meters/meter.rules.js';
import type { Mode } from '../finance/usage-value.schema.js';

/* The account reads (USG-36, USG-65). */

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
  /** What the limit counts: settled in its current window plus everything held in its scope. */
  readonly countedMicrousd: bigint;
  readonly settledMicrousd: bigint;
  readonly heldMicrousd: bigint;
  readonly remainingMicrousd: bigint;
}

export type AccountUsage =
  | { readonly status: 'account_missing' }
  | {
      readonly status: 'account';
      readonly accountId: string;
      /** The account's own latest freeze change; the platform's is `readPlatformFreeze`'s. */
      readonly freeze: FreezeState | null;
      readonly mode: Mode;
      /** What of the account's settled money is an estimate that may still be corrected. */
      readonly provisionalMicrousd: bigint;
      /** The account's limits, then the platform's, in this mode. */
      readonly limits: readonly LimitUsage[];
    };

export interface ScopeSpending extends Scope {
  readonly settledMicrousd: bigint;
  readonly heldMicrousd: bigint;
}

export type AccountSpending =
  | { readonly status: 'account_missing' }
  | { readonly status: 'page'; readonly scopes: readonly ScopeSpending[] }
  | Refusal;
