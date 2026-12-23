import type { Mode } from '../finance/usage-value.schema.js';

/* Read-only views (USG-35, USG-36). */

export interface AttemptView {
  readonly attemptId: string;
  readonly attemptKey: string;
  readonly source: string;
  readonly provider: string;
  readonly item: string;
  /** The upstream execution host, when it was known before dispatch. */
  readonly host: string | null;
  readonly state: 'reserved' | 'authorized' | 'settled' | 'released';
  readonly amountMicrousd: bigint;
  readonly effectId: string | null;
  /** The provider's exact USD cost, once settled. */
  readonly costUsd: string | null;
  readonly costMicrousd: bigint | null;
  /** Whether the provider stated the cost or the caller estimated it, once settled. */
  readonly costBasis: 'reported' | 'estimated' | null;
  readonly measurements: Readonly<Record<string, number>> | null;
  /** Who booked the cost: `runtime`, or the operator who resolved it in an earlier version. */
  readonly settledBy: string | null;
}

export interface AllocationView {
  readonly source: string;
  readonly provider: string;
  readonly item: string;
  readonly capMicrousd: bigint;
  readonly settledMicrousd: bigint;
  readonly reservedMicrousd: bigint;
}

export interface OperationView {
  readonly operationId: string;
  readonly taskKey: string;
  readonly mode: Mode;
  readonly accountId: string;
  readonly actorId: string;
  readonly purpose: string;
  readonly storyId: string | null;
  readonly execution: string | null;
  readonly capMicrousd: bigint;
  readonly maxAttempts: number;
  readonly deadline: string;
  readonly openedAt: string;
  readonly closedAt: string | null;
  readonly outcome: 'delivered' | 'failed' | null;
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
