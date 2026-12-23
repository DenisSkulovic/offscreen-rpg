import {
  describePosition,
  type AllocationMoney,
  type Route,
} from '../meters/meter.rules.js';
import type { OperationView } from './operation-view.types.js';

type AllocationTotals = Pick<
  OperationView,
  'settledMicrousd' | 'reservedMicrousd' | 'unreservedMicrousd' | 'heldMicrousd'
>;

/** USG-35: what an operation's allocations add up to. Overspending one gives none back. */
export function totalAllocations(
  closed: boolean,
  allocations: readonly AllocationMoney[],
): AllocationTotals {
  const sum = (amount: (a: AllocationMoney) => bigint) =>
    allocations.reduce((total, a) => total + amount(a), 0n);
  const heldMicrousd = sum((a) => describePosition({ closed }, a).held);
  const reservedMicrousd = sum((a) => a.reservedMicrousd);
  return {
    settledMicrousd: sum((a) => a.settledMicrousd),
    reservedMicrousd,
    unreservedMicrousd: heldMicrousd - reservedMicrousd,
    heldMicrousd,
  };
}

export function sortByRoute<R extends Route>(routes: readonly R[]): R[] {
  const name = (r: Route) => JSON.stringify([r.source, r.provider, r.item]);
  return [...routes].sort((x, y) => name(x).localeCompare(name(y)));
}
