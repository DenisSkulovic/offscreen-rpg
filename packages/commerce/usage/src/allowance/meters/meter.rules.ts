import type { CalendarWindow } from '../../db/calendar.types.js';

export interface Route {
  readonly source: string;
  readonly provider: string;
  readonly item: string;
}

/** A consumption scope: an absent part is wider. */
export interface Scope {
  readonly source: string | null;
  readonly provider: string | null;
  readonly item: string | null;
}

/** The money of one stored meter. */
export interface MeterMoney {
  readonly id: string;
  readonly settled: bigint;
  readonly held: bigint;
}

/** What a meter settled in the current day, week and month. */
export type CalendarSums = Readonly<Record<CalendarWindow, bigint>>;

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

/** The separator of a scope key; no scope part contains it (USG-271). */
const SEPARATOR = '\u001f';

/** One route as one comparable text: equal for equal routes. */
export function buildRouteKey({ source, provider, item }: Route): string {
  return JSON.stringify([source, provider, item]);
}

/** The five scopes a route belongs to, widest first (USG-62). */
export function listScopes({
  source,
  provider,
  item,
}: Route): readonly Scope[] {
  return [
    { source: null, provider: null, item: null },
    { source, provider: null, item: null },
    { source: null, provider, item: null },
    { source, provider, item: null },
    { source, provider, item },
  ];
}

/** The stored `usage_meter.scope_key` of a scope. */
export function buildScopeKey(scope: Scope): string {
  return [scope.source ?? '', scope.provider ?? '', scope.item ?? ''].join(
    SEPARATOR,
  );
}

/** How a meter just read is looked up: by its payer (none for the platform) and scope key. */
export function buildMeterKey(
  accountId: string | null,
  scopeKey: string,
): string {
  return `${accountId ?? ''}|${scopeKey}`;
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

/** A new allocation holds its whole cap: nothing of it is reserved or spent yet. */
export function describeNewPosition(capMicrousd: bigint): Position {
  return { held: capMicrousd, settled: 0n };
}
