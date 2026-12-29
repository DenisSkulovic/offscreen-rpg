import type { InfiniteData, QueryState } from '@tanstack/react-query';
import type { StartState, StoryPage } from '@offscreen/story-play/schemas';
import { retryTransientOnce } from '@offscreen/web-http';
import { isBeingWritten } from './story-state';

const START_POLL_MS = 500;
const START_POLL_MAX_MS = 15_000;
const LIST_POLL_MS = 2_000;
const LIST_POLL_MAX_MS = 30_000;

/** Whether a failed read of a start is followed by another (STW-82). */
export const isPassingFailure = (error: Error | null) =>
  retryTransientOnce(0, error);

/** How many times each start, or list, had been read when nothing of it was last moving. */
const readsAtRest = new WeakMap<object, number>();

/** The delay before the next read of a start; it grows from the start, or from its latest retry. */
export function startPollDelay(query: {
  state: QueryState<StartState>;
}): number | false {
  const { data, status, error, dataUpdateCount, errorUpdateCount } =
    query.state;
  const answered = dataUpdateCount + errorUpdateCount;
  if (status === 'error') {
    if (!isPassingFailure(error)) {
      return false;
    }
  } else if (
    data?.state !== 'being_started' &&
    data?.state !== 'being_set_up'
  ) {
    // A read under way with nothing answered yet says nothing, so the intervals go on growing.
    if (data) {
      readsAtRest.set(query, answered);
    }
    return false;
  }
  const reads = answered - (readsAtRest.get(query) ?? 0);
  return Math.min(START_POLL_MAX_MS, START_POLL_MS * 2 ** reads);
}

/** Whether the latest failure ends the reading of a list (STW-140). */
function endsListReading({
  error,
  fetchMeta,
}: QueryState<InfiniteData<StoryPage>>) {
  if (!error) {
    return false;
  }
  // Another read would clear the failure of a further page and say the refresh had failed.
  return (
    fetchMeta?.fetchMore?.direction === 'forward' || !isPassingFailure(error)
  );
}

/**
 * The delay before the next read of the list while it holds a story that is being written, growing
 * from the last read that held none; every loaded page is read (STW-140).
 */
export function listPollDelay(query: {
  state: QueryState<InfiniteData<StoryPage>>;
}): number | false {
  const { data, dataUpdateCount, errorUpdateCount } = query.state;
  const answered = dataUpdateCount + errorUpdateCount;
  const isMoving = data?.pages.some((page) =>
    page.items.some(({ state }) => isBeingWritten(state)),
  );
  if (!isMoving) {
    if (data) {
      readsAtRest.set(query, answered);
    }
    return false;
  }
  if (endsListReading(query.state)) {
    return false;
  }
  // A new server render sets the counts back; counting begins anew from there.
  const atRest = Math.min(readsAtRest.get(query) ?? 0, answered);
  readsAtRest.set(query, atRest);
  const reads = answered - atRest;
  return Math.min(LIST_POLL_MAX_MS, LIST_POLL_MS * 2 ** Math.max(0, reads - 1));
}
