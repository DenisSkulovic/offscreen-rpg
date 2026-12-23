/*
 * What a route is in the meters and what an allocation puts into them (USG-38, USG-62).
 */

/** The calendar of `day`, `week` and `month` windows (USG-5). */
export const PLATFORM_TIME_ZONE = 'Europe/Vilnius';

/** The platform's calendar periods around an instant (USG-5). */
export interface Calendar {
  readonly day: string;
  readonly weekStart: string;
  readonly monthStart: string;
  readonly periods: Record<
    'day' | 'week' | 'month',
    { readonly start: string; readonly end: string }
  >;
}

/** The separator of a scope key; no scope part contains it. */
const SEPARATOR = '\u001f';

export interface Route {
  readonly source: string;
  readonly provider: string;
  readonly item: string;
}

/** One route as one comparable text: equal for equal routes. */
export const buildRouteKey = ({ source, provider, item }: Route): string =>
  JSON.stringify([source, provider, item]);

/** A consumption scope: an absent part is wider. */
export interface Scope {
  readonly source: string | null;
  readonly provider: string | null;
  readonly item: string | null;
}

/** The five scopes a route belongs to, widest first (USG-62). */
export const listScopes = ({ source, provider, item }: Route): Scope[] => [
  { source: null, provider: null, item: null },
  { source, provider: null, item: null },
  { source: null, provider, item: null },
  { source, provider, item: null },
  { source, provider, item },
];

/** The stored `usage_meter.scope_key` of a scope. */
export const buildScopeKey = (scope: Scope): string =>
  [scope.source ?? '', scope.provider ?? '', scope.item ?? ''].join(SEPARATOR);

/** The money of one stored meter. */
export interface MeterMoney {
  readonly id: string;
  readonly settled: bigint;
  readonly held: bigint;
}

/** How a meter just read is looked up: by its payer (none for the platform) and scope key. */
export const buildMeterKey = (accountId: string | null, scopeKey: string) =>
  `${accountId ?? ''}|${scopeKey}`;

/** What an allocation puts into the meters. */
export interface Position {
  /** Reserved plus, while the operation is open, the unreserved remainder. */
  readonly held: bigint;
  readonly settled: bigint;
}

export interface OperationState {
  readonly closed: boolean;
}

export interface AllocationMoney {
  readonly capMicrousd: bigint;
  readonly settledMicrousd: bigint;
  readonly reservedMicrousd: bigint;
}

export function describePosition(
  op: OperationState,
  allocation: AllocationMoney,
): Position {
  const { capMicrousd, settledMicrousd, reservedMicrousd } = allocation;
  const unreserved = capMicrousd - settledMicrousd - reservedMicrousd;
  return {
    held: op.closed
      ? reservedMicrousd
      : (unreserved > 0n ? unreserved : 0n) + reservedMicrousd,
    settled: settledMicrousd,
  };
}
