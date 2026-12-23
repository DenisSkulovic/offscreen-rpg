import type { CountedLimit, LimitRow } from '../counting/limit-count.rules.js';
import type { openInput } from './admission.schema.js';
import { scopeKeyOf, scopesOf, type Route } from '../meters/meter.rules.js';
import {
  conflict,
  type Conflict,
  type DenyReason,
} from '../finance/refusal.rules.js';

/* Whether an operation may open (USG-9 to USG-13, USG-64), decided from what was read. */

export type Opening = ReturnType<typeof openInput.parse>;
type Allocations = Opening['allocations'];

/** What each scope would hold beyond today if every allocation were admitted, by scope key. */
function demandOf(allocations: Allocations): Map<string, bigint> {
  const demand = new Map<string, bigint>();
  for (const route of allocations) {
    for (const key of scopesOf(route).map(scopeKeyOf)) {
      demand.set(key, (demand.get(key) ?? 0n) + route.maxMicrousd);
    }
  }
  return demand;
}

/** USG-9: the limits whose scope is one of the five of any of the allocations. */
export function applicableLimits(
  limits: readonly LimitRow[],
  allocations: Allocations,
): LimitRow[] {
  const demand = demandOf(allocations);
  return limits.filter((limit) => demand.has(scopeKeyOf(limit)));
}

/** USG-10: the account's lifetime limit of scope everything; without it there is nothing to spend. */
const isAllowance = (limit: LimitRow): boolean =>
  limit.accountId !== null &&
  limit.window === 'lifetime' &&
  limit.source === null &&
  limit.provider === null &&
  limit.item === null;

/** USG-10, USG-12: why the allocations are not admitted. The account's limits come before the platform's. */
export function admissionRefusal(facts: {
  readonly payer: DenyReason | undefined;
  readonly activeLimits: readonly LimitRow[];
  /** What the applicable ones of them count now. */
  readonly counted: readonly CountedLimit[];
  readonly allocations: Allocations;
}): DenyReason | undefined {
  const { payer, activeLimits, counted, allocations } = facts;
  if (payer !== undefined) {
    return payer;
  }
  if (!activeLimits.some(isAllowance)) {
    return 'account_limit_exceeded';
  }
  const demand = demandOf(allocations);
  const exceeded = counted.filter(
    ({ limit, remainingMicrousd }) =>
      remainingMicrousd < (demand.get(scopeKeyOf(limit)) ?? 0n),
  );
  if (exceeded.some(({ limit }) => limit.accountId !== null)) {
    return 'account_limit_exceeded';
  }
  return exceeded.length > 0 ? 'platform_limit_exceeded' : undefined;
}

interface OpenedOperation extends Pick<
  Opening,
  'mode' | 'accountId' | 'maxAttempts' | 'actorId' | 'purpose' | 'storyId'
> {
  readonly operationId: string;
  /** Whether its deadline is the instant the request names. */
  readonly sameDeadline: boolean;
  readonly allocations: readonly (Route & { readonly capMicrousd: bigint })[];
}

const sameAllocations = (
  held: OpenedOperation['allocations'],
  asked: Allocations,
): boolean => {
  const key = (r: Route) => JSON.stringify([r.source, r.provider, r.item]);
  const wanted = new Map(asked.map((a) => [key(a), a.maxMicrousd]));
  return (
    held.length === wanted.size &&
    held.every((a) => wanted.get(key(a)) === a.capMicrousd)
  );
};

/** USG-11: the answer the task key already has, if it was used; allocations compare as a set. */
export function replayedOpening(
  held: OpenedOperation | undefined,
  asked: Opening,
):
  | { readonly status: 'existing'; readonly operationId: string }
  | Conflict
  | undefined {
  if (held === undefined) {
    return undefined;
  }
  const same =
    held.mode === asked.mode &&
    held.accountId === asked.accountId &&
    held.maxAttempts === asked.maxAttempts &&
    held.sameDeadline &&
    held.actorId === asked.actorId &&
    held.purpose === asked.purpose &&
    held.storyId === asked.storyId &&
    sameAllocations(held.allocations, asked.allocations);
  return same
    ? { status: 'existing', operationId: held.operationId }
    : conflict;
}

/** The window of an elapsed limit an admitted operation is counted in. */
export interface JoinedWindow {
  readonly limitId: string;
  readonly startsAt: string;
  /** The length of the window this operation opens; null when it joins a current one. */
  readonly opensMinutes: number | null;
}

/** USG-64: each elapsed limit's current window, or a new one that starts at the admission time. */
export function windowsToJoin(
  counted: readonly CountedLimit[],
  at: string,
): JoinedWindow[] {
  return counted
    .filter(({ limit }) => limit.window === 'elapsed')
    .map(({ limit, newestWindow }) =>
      newestWindow?.current === true
        ? {
            limitId: limit.id,
            startsAt: newestWindow.startsAt,
            opensMinutes: null,
          }
        : {
            limitId: limit.id,
            startsAt: at,
            opensMinutes: limit.durationMinutes,
          },
    );
}
