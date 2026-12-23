import type { CountedLimit } from '../limits/limit.rules.js';
import type { openInput } from './admission.schema.js';
import type { Route } from '../meters/meter.rules.js';
import { conflict, type Conflict } from '../finance/refusal.types.js';

/* What a repeated opening answers and which windows a new one joins (USG-11, USG-64). */

export type Opening = ReturnType<typeof openInput.parse>;
type Allocations = Opening['allocations'];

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
