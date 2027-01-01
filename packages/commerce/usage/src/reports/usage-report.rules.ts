import { buildRouteKey } from '../allowance/meters/meter.rules.js';
import type {
  AllocationMoney,
  Route,
} from '../allowance/meters/meter.rules.js';
import type { Mode } from '../input/input-value.schema.js';
import type { ModeTotals, OperationView } from './usage-report.types.js';

/** What the list's totals are read from: at most one row of each kind for an account and mode. */
export interface TotalRows {
  readonly allowances: readonly AllowanceRow[];
  readonly spent: readonly SpentRow[];
  readonly provisional: readonly ProvisionalRow[];
}

type AllocationTotals = Pick<
  OperationView,
  'settledMicrousd' | 'reservedMicrousd' | 'unreservedMicrousd' | 'heldMicrousd'
>;

interface AccountModeRow {
  readonly accountId: string | null;
  readonly mode: Mode;
}

interface AllowanceRow extends AccountModeRow {
  readonly amountMicrousd: bigint;
}

interface SpentRow extends AccountModeRow {
  readonly settledMicrousd: bigint;
}

interface ProvisionalRow extends AccountModeRow {
  readonly microusd: string;
}

/** What an operation's allocations add up to (USG-211). Overspending one gives none back. */
export function totalAllocations(
  closed: boolean,
  allocations: readonly AllocationMoney[],
): AllocationTotals {
  // A closed operation leaves nothing to reserve (USG-199).
  const unreservedMicrousd = closed ? 0n : sumOver(allocations, findUnreserved);
  const reservedMicrousd = sumOver(
    allocations,
    (allocation) => allocation.reservedMicrousd,
  );
  return {
    settledMicrousd: sumOver(
      allocations,
      (allocation) => allocation.settledMicrousd,
    ),
    reservedMicrousd,
    unreservedMicrousd,
    heldMicrousd: reservedMicrousd + unreservedMicrousd,
  };
}

/** One account's totals in `mode` (USG-226). */
export function toModeTotals(
  { allowances, spent, provisional }: TotalRows,
  accountId: string,
  mode: Mode,
): ModeTotals {
  const allowance = findOwn(allowances, accountId, mode);
  return {
    allowanceMicrousd: allowance?.amountMicrousd ?? null,
    spentMicrousd: findOwn(spent, accountId, mode)?.settledMicrousd ?? 0n,
    provisionalMicrousd: toProvisional(provisional, accountId, mode),
  };
}

/** What of an account's settled money in `mode` may still be corrected (USG-219). */
export function toProvisional(
  rows: readonly ProvisionalRow[],
  accountId: string,
  mode: Mode,
): bigint {
  return BigInt(findOwn(rows, accountId, mode)?.microusd ?? 0);
}

export function sortByRoute<R extends Route>(
  routes: readonly R[],
): readonly R[] {
  return [...routes].sort((a, b) =>
    buildRouteKey(a).localeCompare(buildRouteKey(b)),
  );
}

function sumOver(
  allocations: readonly AllocationMoney[],
  pickAmount: (allocation: AllocationMoney) => bigint,
): bigint {
  return allocations.reduce(
    (total, allocation) => total + pickAmount(allocation),
    0n,
  );
}

/** The rest of a cap; none where a cost overran it. */
function findUnreserved({
  capMicrousd,
  settledMicrousd,
  reservedMicrousd,
}: AllocationMoney): bigint {
  const rest = capMicrousd - settledMicrousd - reservedMicrousd;
  return rest > 0n ? rest : 0n;
}

function findOwn<R extends AccountModeRow>(
  rows: readonly R[],
  accountId: string,
  mode: Mode,
): R | undefined {
  return rows.find((row) => row.accountId === accountId && row.mode === mode);
}
