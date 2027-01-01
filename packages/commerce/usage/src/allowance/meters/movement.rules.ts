import type { Mode } from '../../input/input-value.schema.js';
import { buildScopeKey, listScopes } from './meter.rules.js';
import type { Route, Scope } from './meter.rules.js';

/** What one call of an operation settled, or a correction adds or takes back. */
export interface Movement {
  readonly op: MovingOperation;
  readonly route: Route;
  readonly settled: bigint;
}

/** What one meter of a payer, none for the platform, gains on one day. */
export interface MeterGain {
  readonly accountId: string | null;
  readonly mode: Mode;
  readonly scope: Scope;
  readonly day: string;
  readonly settled: bigint;
}

/** The gains of one payer in one mode. */
export interface PayerGains {
  readonly accountId: string | null;
  readonly mode: Mode;
  readonly gains: readonly MeterGain[];
}

/** The operation facts a movement is attributed by. */
interface MovingOperation {
  readonly id: string;
  readonly mode: Mode;
  readonly accountId: string;
  readonly openedDay: string;
}

/**
 * What a transaction's movements add to each meter on each day, once for each, the platform's first.
 * The order follows from the meters alone, so that every transaction writes them in the same one
 * (USG-321).
 */
export function addUpGains(
  movements: readonly Movement[],
): readonly MeterGain[] {
  const gains = new Map<string, MeterGain>();
  for (const gain of movements.flatMap(listGains)) {
    const key = buildGainKey(gain);
    const settled = (gains.get(key)?.settled ?? 0n) + gain.settled;
    gains.set(key, { ...gain, settled });
  }
  return [...gains]
    .sort(([one], [other]) => (one < other ? -1 : 1))
    .map(([, gain]) => gain);
}

/** The gains by payer and mode, in the order in which they stand. */
export function groupByPayer(
  gains: readonly MeterGain[],
): readonly PayerGains[] {
  const payers = new Map<string, PayerGains>();
  for (const gain of gains) {
    const { accountId, mode } = gain;
    const key = `${accountId ?? ''}|${mode}`;
    const earlier = payers.get(key)?.gains ?? [];
    payers.set(key, { accountId, mode, gains: [...earlier, gain] });
  }
  return [...payers.values()];
}

/** The ten meters that a settled cost counts in: five scopes, of the platform and of the payer. */
function listGains({ op, route, settled }: Movement): readonly MeterGain[] {
  const { mode, accountId, openedDay: day } = op;
  return listScopes(route).flatMap((scope) => [
    { accountId: null, mode, scope, day, settled },
    { accountId, mode, scope, day, settled },
  ]);
}

/** Sorts by payer, mode, scope and day: no account and a space come before every account's id. */
function buildGainKey({ accountId, mode, scope, day }: MeterGain): string {
  return [accountId ?? '', mode, buildScopeKey(scope), day].join(' ');
}
