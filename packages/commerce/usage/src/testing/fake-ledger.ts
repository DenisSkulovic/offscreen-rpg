import { randomUUID } from 'node:crypto';
import type { Mode } from '../inputs.js';
import { positionOf } from '../meters.js';
import {
  canonicalDecimal,
  microusdCeil,
  parseDecimal,
  type Decimal,
} from '../money.js';
import type { AttemptView, OperationView } from '../reads.js';

/* The accounts, operations and attempts the fake Usage holds in memory, and their public view. */

type Writable<T> = { -readonly [K in keyof T]: T[K] };

/** A route and the most that may be spent on it. */
interface RouteCap {
  readonly source: string;
  readonly provider: string;
  readonly item: string;
  readonly capMicrousd: bigint;
}

export type HeldAttempt = Writable<Omit<AttemptView, 'flags'>> & {
  flags: AttemptView['flags'][number][];
  costBasis: 'reported' | 'estimated';
  /** Whether any outcome was reported for it (USG-21). */
  reported: boolean;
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
  Partial<AttemptView> & { readonly basis?: HeldAttempt['costBasis'] };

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

export const attemptOf = ({
  basis: costBasis = 'reported',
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
    costBasis,
    reported: seed.state === 'settled',
    ...seed,
    costUsd,
    costMicrousd: costUsd === null ? null : microusdCeil(parseDecimal(costUsd)),
    flags: [...(seed.flags ?? [])],
  };
};

export function operationOf(seed: SeededOperation): HeldOperation {
  const attempts = (seed.attempts ?? []).map(attemptOf);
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
    allocations:
      seed.allocations ??
      attempts.map(({ source, provider, item, amountMicrousd }) => ({
        source,
        provider,
        item,
        capMicrousd: amountMicrousd,
      })),
  };
}

export const onRoute =
  (route: Omit<RouteCap, 'capMicrousd'>) =>
  (other: Omit<RouteCap, 'capMicrousd'>): boolean =>
    route.source === other.source &&
    route.provider === other.provider &&
    route.item === other.item;

const sum = (amounts: readonly bigint[]) =>
  amounts.reduce((total, amount) => total + amount, 0n);

const HOLDING: ReadonlySet<string> = new Set(['reserved', 'authorized']);

/** An allocation with what its attempts settled and still hold. */
export function spendingOf(op: HeldOperation, allocation: RouteCap) {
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
function totalUsd(costs: readonly string[]): string {
  const values = costs.map(parseDecimal);
  const exponent = Math.min(0, ...values.map((value) => value.exponent));
  const scaled = (value: Decimal) =>
    value.coefficient * 10n ** BigInt(value.exponent - exponent);
  const coefficient = sum(values.map(scaled));
  return canonicalDecimal(
    parseDecimal(`${String(coefficient)}e${String(exponent)}`),
  );
}

const routeName = (a: RouteCap) =>
  JSON.stringify([a.source, a.provider, a.item]);

/** USG-35: the operation as `readOperation` shows it. */
export function viewOf(op: HeldOperation): OperationView {
  const allocations = op.allocations
    .map((allocation) => spendingOf(op, allocation))
    .sort((x, y) => routeName(x).localeCompare(routeName(y)));
  const closed = op.closedAt !== null;
  const total = (of: (a: (typeof allocations)[number]) => bigint) =>
    sum(allocations.map(of));
  const settledMicrousd = total((a) => a.settledMicrousd);
  const reservedMicrousd = total((a) => a.reservedMicrousd);
  return {
    ...op,
    capMicrousd: total((a) => a.capMicrousd),
    settledUsd: totalUsd(op.attempts.flatMap((a) => a.costUsd ?? [])),
    settledMicrousd,
    reservedMicrousd,
    unreservedMicrousd: closed
      ? 0n
      : total((a) => {
          const left = a.capMicrousd - a.settledMicrousd - a.reservedMicrousd;
          return left > 0n ? left : 0n;
        }),
    heldMicrousd: total((a) => positionOf({ closed }, a).held),
    allocations,
    attempts: op.attempts.map(
      ({ costBasis: _basis, reported: _reported, ...attempt }) => ({
        ...attempt,
        flags: [...attempt.flags],
      }),
    ),
  };
}
