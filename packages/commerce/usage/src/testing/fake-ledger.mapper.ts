import { randomUUID } from 'node:crypto';
import type { Mode } from '../finance/usage-value.schema.js';
import type { Route } from '../meters/meter.rules.js';
import {
  canonicalDecimal,
  microusdCeil,
  parseDecimal,
  type Decimal,
} from '../money/money.rules.js';
import {
  sortByRoute,
  totalAllocations,
} from '../reports/usage-report.rules.js';
import type {
  AttemptView,
  OperationView,
} from '../reports/usage-report.types.js';

/* The accounts, operations and attempts the fake Usage holds in memory, and their public view. */

type Writable<T> = { -readonly [K in keyof T]: T[K] };

/** A route and the most that may be spent on it. */
interface RouteCap extends Route {
  readonly capMicrousd: bigint;
}

export type HeldAttempt = Writable<AttemptView> & {
  /** When it settled, and when its record is next to be read (USG-73). */
  endedAt: string | null;
  reconcileAfter: string | null;
};

type OperationFacts = Omit<
  OperationView,
  | 'allocations'
  | 'attempts'
  | 'capMicrousd'
  | 'settledUsd'
  | 'settledMicrousd'
  | 'reservedMicrousd'
  | 'unreservedMicrousd'
  | 'heldMicrousd'
>;
export type HeldOperation = Writable<OperationFacts> & {
  readonly allocations: readonly RouteCap[];
  readonly attempts: HeldAttempt[];
};

/** An attempt a case starts with: what it does not say is an ordinary call's. */
export type SeededAttempt = Pick<AttemptView, 'attemptId' | 'attemptKey'> &
  Partial<Omit<HeldAttempt, 'costBasis'>> & {
    /** Of its cost: `reported` when a settled attempt does not say. */
    readonly basis?: 'reported' | 'estimated';
  };

/** An operation a case starts with; without allocations it has those of its attempts. */
export type SeededOperation = Pick<OperationView, 'operationId'> &
  Partial<OperationFacts> & {
    readonly allocations?: readonly RouteCap[];
    readonly attempts?: readonly SeededAttempt[];
  };

export interface Ledger {
  readonly accounts: { readonly userId: string; readonly accountId: string }[];
  readonly operations: HeldOperation[];
  frozen: boolean;
}

const OPENED = '2026-01-01T00:00:00.000Z';
const FAR = '9999-12-31T00:00:00.000Z';

export const buildHeldAttempt = ({
  basis = 'reported',
  ...seed
}: SeededAttempt): HeldAttempt => {
  const costUsd = seed.costUsd ?? (seed.state === 'settled' ? '0' : null);
  return {
    source: 'source',
    provider: 'provider',
    item: 'item',
    host: null,
    state: 'reserved',
    amountMicrousd: 0n,
    effectId: null,
    measurements: null,
    settledBy: seed.state === 'settled' ? 'runtime' : null,
    endedAt: seed.state === 'settled' ? OPENED : null,
    reconcileAfter: null,
    ...seed,
    costUsd,
    costBasis: costUsd === null ? null : basis,
    costMicrousd: costUsd === null ? null : microusdCeil(parseDecimal(costUsd)),
  };
};

/** One allocation for each route of these attempts, of all they reserved. */
function buildAllocations(attempts: readonly HeldAttempt[]): RouteCap[] {
  const routes = attempts.filter(
    (attempt, index) => attempts.findIndex(onRoute(attempt)) === index,
  );
  return routes.map((route) => ({
    source: route.source,
    provider: route.provider,
    item: route.item,
    capMicrousd: sum(
      attempts.filter(onRoute(route)).map((a) => a.amountMicrousd),
    ),
  }));
}

export function buildHeldOperation(seed: SeededOperation): HeldOperation {
  const attempts = (seed.attempts ?? []).map(buildHeldAttempt);
  return {
    taskKey: `task/${seed.operationId}`,
    mode: 'scripted' satisfies Mode,
    accountId: randomUUID(),
    actorId: 'actor',
    purpose: 'purpose',
    storyId: null,
    execution: null,
    maxAttempts: 1000,
    deadline: FAR,
    openedAt: OPENED,
    closedAt: null,
    outcome: null,
    ...seed,
    attempts,
    allocations: seed.allocations ?? buildAllocations(attempts),
  };
}

export const onRoute =
  (route: Route) =>
  (other: Route): boolean =>
    route.source === other.source &&
    route.provider === other.provider &&
    route.item === other.item;

const sum = (amounts: readonly bigint[]) =>
  amounts.reduce((total, amount) => total + amount, 0n);

const HOLDING: ReadonlySet<string> = new Set(['reserved', 'authorized']);

/** An allocation with what its attempts settled and still hold. */
export function calculateAllocationSpending(
  op: HeldOperation,
  allocation: RouteCap,
) {
  const attempts = op.attempts.filter(onRoute(allocation));
  return {
    ...allocation,
    settledMicrousd: sum(attempts.map((a) => a.costMicrousd ?? 0n)),
    reservedMicrousd: sum(
      attempts.filter((a) => HOLDING.has(a.state)).map((a) => a.amountMicrousd),
    ),
  };
}

/** The exact sum of decimal USD amounts. */
function sumUsd(costs: readonly string[]): string {
  const values = costs.map(parseDecimal);
  const exponent = Math.min(0, ...values.map((value) => value.exponent));
  const scaled = (value: Decimal) =>
    value.coefficient * 10n ** BigInt(value.exponent - exponent);
  const coefficient = sum(values.map(scaled));
  return canonicalDecimal(
    parseDecimal(`${String(coefficient)}e${String(exponent)}`),
  );
}

/** USG-35: the operation as `readOperation` shows it. */
export function describeOperation(op: HeldOperation): OperationView {
  const allocations = sortByRoute(
    op.allocations.map((allocation) =>
      calculateAllocationSpending(op, allocation),
    ),
  );
  return {
    ...op,
    capMicrousd: sum(allocations.map((a) => a.capMicrousd)),
    settledUsd: sumUsd(op.attempts.flatMap((a) => a.costUsd ?? [])),
    ...totalAllocations(op.closedAt !== null, allocations),
    allocations,
    attempts: op.attempts.map(
      ({ endedAt: _endedAt, reconcileAfter: _reconcileAfter, ...attempt }) =>
        attempt,
    ),
  };
}

/** Keeps in memory the reported cost that replaces the attempt's estimate (USG-74). */
export function correctHeld(
  attempt: HeldAttempt,
  { costUsd, costMicrousd }: Pick<HeldAttempt, 'costUsd' | 'costMicrousd'>,
  measurements: HeldAttempt['measurements'] | undefined,
): void {
  Object.assign(attempt, {
    ...{ costUsd, costMicrousd },
    costBasis: 'reported',
    reconcileAfter: null,
    measurements: measurements ?? attempt.measurements,
  } satisfies Partial<HeldAttempt>);
}
