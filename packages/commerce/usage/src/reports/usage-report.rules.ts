import {
  buildRouteKey,
  describePosition,
  type AllocationMoney,
  type Route,
} from '../allowance/meters/meter.rules.js';
import type { Mode } from '../input/input-value.schema.js';
import type { ModeTotals, OperationView } from './usage-report.types.js';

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

interface AccountModeRow {
  readonly accountId: string | null;
  readonly mode: Mode;
}

/** What the list's totals are read from: at most one row of each kind for an account and mode. */
interface TotalRows {
  readonly allowances: readonly (AccountModeRow & {
    readonly amountMicrousd: bigint;
  })[];
  readonly spent: readonly (AccountModeRow & {
    readonly settledMicrousd: bigint;
  })[];
  readonly provisional: readonly ProvisionalRow[];
}

type ProvisionalRow = AccountModeRow & { readonly microusd: string };

const isOf =
  (accountId: string, mode: Mode) =>
  (row: AccountModeRow): boolean =>
    row.accountId === accountId && row.mode === mode;

/** USG-36: what of an account's settled money in `mode` may still be corrected. */
export function toProvisional(
  rows: readonly ProvisionalRow[],
  accountId: string,
  mode: Mode,
): bigint {
  return BigInt(rows.find(isOf(accountId, mode))?.microusd ?? 0);
}

/** USG-71: one account's totals in `mode`. */
export function toModeTotals(
  { allowances, spent, provisional }: TotalRows,
  accountId: string,
  mode: Mode,
): ModeTotals {
  const own = isOf(accountId, mode);
  return {
    allowanceMicrousd: allowances.find(own)?.amountMicrousd ?? null,
    spentMicrousd: spent.find(own)?.settledMicrousd ?? 0n,
    provisionalMicrousd: toProvisional(provisional, accountId, mode),
  };
}

export function sortByRoute<R extends Route>(routes: readonly R[]): R[] {
  return [...routes].sort((x, y) =>
    buildRouteKey(x).localeCompare(buildRouteKey(y)),
  );
}
