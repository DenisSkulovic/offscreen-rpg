import type { Mode } from '../finance/usage-value.schema.js';

/* The operator's list of paying accounts (USG-71). */

export interface ModeTotals {
  /** The lifetime limit over all spending, or none. */
  readonly allowanceMicrousd: bigint | null;
  readonly spentMicrousd: bigint;
  /** What of it is an estimate that may still be corrected. */
  readonly provisionalMicrousd: bigint;
}

export interface ListedAccount {
  readonly userId: string;
  readonly createdAt: string;
  readonly frozen: boolean;
  readonly modes: Readonly<Record<Mode, ModeTotals>>;
}
