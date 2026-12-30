import type { StoryView } from '@offscreen/story-play/schemas';
import { isOwnerRefusal } from '@offscreen/web-http';
import type { QueryState } from '@tanstack/react-query';
import type { PassageRead, StorySnapshot } from './queries';

const DELAYS_MS = [2_000, 5_000, 10_000] as const;
/** Successful reads while an illustration is pending and nothing has changed (SPW-48). */
const PENDING_DELAYS_MS = [2_000, 5_000, 10_000, 30_000] as const;

/** The passage's illustration, or any picture that it offers, is being drawn. */
const illustrationPending = (passage: StoryView['passage']) =>
  passage?.illustration?.state === 'pending' ||
  (passage?.pictures?.some(({ state }) => state === 'pending') ?? false);

/** The time since a picture was asked for grows with each read; it is no change. */
const changesOnly = (key: string, value: unknown) =>
  key === 'askedMsAgo' ? undefined : value;

/** The error count at the last successful read: failures since then drive the backoff. */
const errorsBeforeSuccess = new WeakMap<object, number>();
/** The view a pending illustration was first read with, and the read count at that point. */
const pendingSince = new WeakMap<object, { view: string; reads: number }>();

/** Unchanged pending reads back off; any change of the view starts again. */
function pendingDelay(query: object, view: string, reads: number): number {
  const since = pendingSince.get(query);
  if (since?.view !== view) {
    pendingSince.set(query, { view, reads });
    return PENDING_DELAYS_MS[0];
  }
  const step = Math.min(reads - since.reads, PENDING_DELAYS_MS.length - 1);
  return PENDING_DELAYS_MS[step] ?? PENDING_DELAYS_MS[0];
}

/** The delay before the next read of unsettled work, or false once it has settled or the owner is refused. */
function pollDelay<T>(
  query: { state: QueryState<T> },
  unsettled: (data: T | undefined) => 'writing' | 'pending' | false,
): number | false {
  const { data, error, status, errorUpdateCount } = query.state;
  if (status !== 'error') {
    errorsBeforeSuccess.set(query, errorUpdateCount);
  }
  const work = unsettled(data);
  if (work === false || isOwnerRefusal(error)) {
    return false;
  }
  const failures =
    errorUpdateCount - (errorsBeforeSuccess.get(query) ?? errorUpdateCount);
  if (failures === 0 && work === 'pending') {
    return pendingDelay(
      query,
      JSON.stringify(data, changesOnly),
      query.state.dataUpdateCount,
    );
  }
  return DELAYS_MS[Math.min(failures, DELAYS_MS.length - 1)] ?? DELAYS_MS[0];
}

/** A failed step is settled: it waits for a click. */
const storyWork = (data: StorySnapshot | undefined) => {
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

/** The story is read again while a step is writing or an illustration is pending. */
export const storyPollDelay = (query: { state: QueryState<StorySnapshot> }) =>
  pollDelay(query, storyWork);
