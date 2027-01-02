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

/** The money of one total: its rows, several for a total of the platform in parts (USG-327). */
export interface MeterMoney {
  readonly ids: readonly string[];
  readonly settled: bigint;
}

/** What a meter settled in the current day, week and month. */
export type CalendarSums = Readonly<Record<CalendarWindow, bigint>>;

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
