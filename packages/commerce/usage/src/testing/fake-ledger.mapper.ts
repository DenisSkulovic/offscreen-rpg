import { randomUUID } from 'node:crypto';
import type { Route } from '../allowance/meters/meter.rules.js';
import {
  canonicalDecimal,
  microusdCeil,
  parseDecimal,
} from '../money/money.rules.js';
import {
  sortByRoute,
  totalAllocations,
} from '../reports/usage-report.rules.js';
import { MAX_ATTEMPTS } from '../spending/operations/operation.schema.js';
import type {
  AllocationView,
  AttemptView,
  OperationView,
} from '../reports/usage-report.types.js';

export type HeldAttempt = Writable<
  AttemptView & {
    /** When its record is next to be read (USG-73). */
    readonly reconcileAfter: string | null;
  }
>;

export type HeldOperation = Writable<
  OperationFacts & {
    readonly allocations: readonly RouteCap[];
    readonly attempts: readonly HeldAttempt[];
  }
>;

/** An attempt a case starts with: what it does not say is an ordinary call's. */
export type SeededAttempt = Pick<AttemptView, 'attemptId' | 'attemptKey'> &
  Partial<Omit<HeldAttempt, 'costBasis'>> & {
    /** Of its cost: `reported` when a settled attempt does not say. */
    readonly basis?: NonNullable<AttemptView['costBasis']>;
  };

/** An operation a case starts with; without allocations it has those of its attempts. */
export type SeededOperation = Pick<OperationView, 'operationId'> &
  Partial<OperationFacts> & {
    readonly allocations?: readonly RouteCap[];
    readonly attempts?: readonly SeededAttempt[];
  };

/** The accounts, operations and attempts the fake Usage holds in memory. */
export interface Ledger {
  readonly accounts: readonly {
    readonly userId: string;
    readonly accountId: string;
  }[];
  readonly operations: readonly HeldOperation[];
  readonly frozen: boolean;
}

type Writable<T> = { -readonly [K in keyof T]: T[K] };

/** A route and the most that may be spent on it. */
interface RouteCap extends Route {
  readonly capMicrousd: bigint;
}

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

const OPENED = '2026-01-01T00:00:00.000Z';
const FAR = '9999-12-31T00:00:00.000Z';
const HOLDING: ReadonlySet<string> = new Set(['reserved', 'authorized']);

export function buildHeldOperation(seed: SeededOperation): HeldOperation {
  const attempts = (seed.attempts ?? []).map(buildHeldAttempt);
  return {
    taskKey: `task/${seed.operationId}`,
    mode: 'scripted',
    accountId: randomUUID(),
    actorId: 'actor',
    purpose: 'purpose',
    subjectId: null,
    execution: null,
    maxAttempts: MAX_ATTEMPTS,
    deadline: FAR,
    openedAt: OPENED,
    closedAt: null,
    outcome: null,
    ...seed,
    attempts,
    allocations: seed.allocations ?? buildAllocations(attempts),
  };
}

export function buildHeldAttempt({
  basis = 'reported',
  ...seed
}: SeededAttempt): HeldAttempt {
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
    ...buildHeldTimes(seed.state),
    reconcileAfter: null,
    ...seed,
    costUsd,
    costBasis: costUsd === null ? null : basis,
    costMicrousd: costUsd === null ? null : microusdCeil(parseDecimal(costUsd)),
  };
}

/** The operation as `findOperation` shows it (USG-35). */
export function describeOperation(op: HeldOperation): OperationView {
  const allocations = sortByRoute(
    op.allocations.map((allocation) =>
      calculateAllocationSpending(op, allocation),
    ),
  );
  return {
    ...op,
    capMicrousd: sum(allocations.map(({ capMicrousd }) => capMicrousd)),
    settledUsd: sumUsd(op.attempts.flatMap(({ costUsd }) => costUsd ?? [])),
    ...totalAllocations(op.closedAt !== null, allocations),
    allocations,
    attempts: op.attempts.map(
      ({ reconcileAfter: _reconcileAfter, ...attempt }) => attempt,
    ),
  };
}

/** An allocation with what its attempts settled and still hold. */
export function calculateAllocationSpending(
  op: HeldOperation,
  allocation: RouteCap,
): AllocationView {
  const attempts = op.attempts.filter((attempt) =>
    isOnRoute(attempt, allocation),
  );
  const holding = attempts.filter(({ state }) => HOLDING.has(state));
  return {
    ...allocation,
    settledMicrousd: sum(
      attempts.map(({ costMicrousd }) => costMicrousd ?? 0n),
    ),
    reservedMicrousd: sum(holding.map(({ amountMicrousd }) => amountMicrousd)),
  };
}

export function isOnRoute(route: Route, other: Route): boolean {
  return (
    route.source === other.source &&
    route.provider === other.provider &&
    route.item === other.item
  );
}

/** The times that an attempt seeded in this state has. */
function buildHeldTimes(
  state: HeldAttempt['state'] = 'reserved',
): Pick<HeldAttempt, 'authorizedAt' | 'endedAt'> {
  return {
    authorizedAt: ['authorized', 'settled'].includes(state) ? OPENED : null,
    endedAt: ['settled', 'released'].includes(state) ? OPENED : null,
  };
}

/** One allocation for each route of these attempts, of all they reserved. */
function buildAllocations(
  attempts: readonly HeldAttempt[],
): readonly RouteCap[] {
  const routes = attempts.filter(
    (attempt, index) =>
      attempts.findIndex((other) => isOnRoute(other, attempt)) === index,
  );
  return routes.map((route) => ({
    source: route.source,
    provider: route.provider,
    item: route.item,
    capMicrousd: sum(
      attempts
        .filter((attempt) => isOnRoute(attempt, route))
        .map(({ amountMicrousd }) => amountMicrousd),
    ),
  }));
}

function sum(amounts: readonly bigint[]): bigint {
  return amounts.reduce((total, amount) => total + amount, 0n);
}

/** The exact sum of decimal USD amounts. */
function sumUsd(costs: readonly string[]): string {
  const values = costs.map(parseDecimal);
  const exponent = Math.min(0, ...values.map((value) => value.exponent));
  const coefficient = sum(
    values.map(
      (value) => value.coefficient * 10n ** BigInt(value.exponent - exponent),
    ),
  );
  return canonicalDecimal(
    parseDecimal(`${String(coefficient)}e${String(exponent)}`),
  );
}
