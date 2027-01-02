import type { StoryView } from '@offscreen/story-play/schemas';
import { isOwnerRefusal } from '@offscreen/web-http';
import type { QueryState } from '@tanstack/react-query';
import type { PassageRead, StorySnapshot } from './queries';

type Waits = readonly [number, ...number[]];

/** Successful reads while a passage is being written and nothing has changed (SPW-65). */
const WRITING_DELAYS_MS: Waits = [2_000, 3_000, 5_000, 10_000];
/** Successful reads while a picture is being drawn and nothing has changed (SPW-48). */
const PENDING_DELAYS_MS: Waits = [2_000, 5_000, 10_000, 30_000];
/** After failed reads in a row while a picture is pending (SPW-48). */
const FAILED_DELAYS_MS: Waits = [5_000, 10_000];
/** With a live stream the reads only make up for a hint that was lost on it (SPW-26). */
const LIVE_DELAY_MS = 10_000;

/** Any picture that the passage offers is being drawn. */
const illustrationPending = (passage: StoryView['passage']) =>
  passage?.pictures?.some(({ state }) => state === 'pending') ?? false;

/** The time since a picture was asked for grows with each read; it is no change. */
const changesOnly = (key: string, value: unknown) =>
  key === 'askedMsAgo' ? undefined : value;

/** For a passage being written, that the page was rendered with a view is no part of it (SPW-65). */
const viewChangesOnly = (key: string, value: unknown) =>
  key === 'rendered' ? undefined : changesOnly(key, value);

/** The error count at the last successful read: failures since then drive the backoff. */
const errorsBeforeSuccess = new WeakMap<object, number>();
/** What unsettled work was first read with, and the read count at that point. */
const unchangedSince = new WeakMap<object, { read: string; reads: number }>();
/** The random share of a wait, by the read it follows. */
const spreads = new WeakMap<object, { reads: number; share: number }>();

/** Unchanged reads back off; any change starts again. */
function unchangedDelay(
  query: object,
  read: string,
  reads: number,
  waits: Waits,
): number {
  const since = unchangedSince.get(query);
  if (since?.read !== read) {
    unchangedSince.set(query, { read, reads });
    return waits[0];
  }
  return waits[Math.min(reads - since.reads, waits.length - 1)] ?? waits[0];
}

/**
 * Up to a quarter shorter or longer (SPW-65). It is drawn once for each read: TanStack Query asks
 * for the interval at every render and starts the wait again when the answer differs.
 */
function spread(query: object, reads: number): number {
  const drawn = spreads.get(query);
  if (drawn?.reads === reads) {
    return drawn.share;
  }
  const share = 0.75 + Math.random() / 2;
  spreads.set(query, { reads, share });
  return share;
}

type Work = 'writing' | 'pending' | false;

/** Every finished read of a query, failed ones too. */
const finishedReads = <T>({
  dataUpdateCount,
  errorUpdateCount,
}: QueryState<T>) => dataUpdateCount + errorUpdateCount;

/** The delay before the next read of unsettled work, or false once it has settled or the owner is refused. */
function pollDelay<T>(
  query: { state: QueryState<T> },
  unsettled: (data: T | undefined) => Work,
): number | false {
  const { data, error, status, errorUpdateCount } = query.state;
  if (status !== 'error') {
    errorsBeforeSuccess.set(query, errorUpdateCount);
  }
  const work = unsettled(data);
  if (work === false || isOwnerRefusal(error)) {
    unchangedSince.delete(query);
    return false;
  }
  // A failed read counts too, so it never brings the next one sooner (SPW-65).
  if (work === 'writing') {
    return unchangedDelay(
      query,
      JSON.stringify(data, viewChangesOnly),
      finishedReads(query.state),
      WRITING_DELAYS_MS,
    );
  }
  const failures =
    errorUpdateCount - (errorsBeforeSuccess.get(query) ?? errorUpdateCount);
  if (failures === 0) {
    return unchangedDelay(
      query,
      JSON.stringify(data, changesOnly),
      query.state.dataUpdateCount,
      PENDING_DELAYS_MS,
    );
  }
  return (
    FAILED_DELAYS_MS[Math.min(failures, FAILED_DELAYS_MS.length) - 1] ??
    FAILED_DELAYS_MS[0]
  );
}

/** A failed step is settled: it waits for a click. */
const storyWork = (data: StorySnapshot | undefined): Work => {
  if (data?.kind !== 'story') {
    return false;
  }
  // A passage being written must be read often, also beside a pending illustration (SPW-26).
  if (data.view.continuation?.state === 'writing') {
    return 'writing';
  }
  return illustrationPending(data.view.passage) ? 'pending' : false;
};

/** A past passage's pending illustration is read again on the pending backoff (SPW-48). */
export const passagePollDelay = (query: { state: QueryState<PassageRead> }) =>
  pollDelay(query, (data) =>
    data?.kind === 'passage' && illustrationPending(data.passage)
      ? 'pending'
      : false,
  );

/**
 * The story is read again while a step is writing or an illustration is pending. `lateness`
 * stretches the waits that SPW-65 does not spread, so that not all readers ask at once.
 */
export function storyPollDelay(
  query: { state: QueryState<StorySnapshot> },
  live: boolean,
  lateness: number,
): number | false {
  const delay = pollDelay(query, storyWork);
  if (delay === false) {
    return false;
  }
  if (live) {
    return Math.max(delay, LIVE_DELAY_MS) * lateness;
  }
  return storyWork(query.state.data) === 'writing'
    ? delay * spread(query, finishedReads(query.state))
    : delay * lateness;
}
