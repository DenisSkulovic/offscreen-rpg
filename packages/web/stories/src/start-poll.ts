import type { QueryState } from '@tanstack/react-query';
import type { StartState } from '@offscreen/story-play/schemas';
import { retryTransientOnce } from '@offscreen/web-http';

const START_POLL_MS = 500;
const START_POLL_MAX_MS = 15_000;

/** Whether a failed read of a start is followed by another (STW-82). */
export const isPassingFailure = (error: Error | null) =>
  retryTransientOnce(0, error);

/** How many times each start had been read when it was last not being started. */
const readsBeforeStart = new WeakMap<object, number>();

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
      readsBeforeStart.set(query, answered);
    }
    return false;
  }
  const reads = answered - (readsBeforeStart.get(query) ?? 0);
  return Math.min(START_POLL_MAX_MS, START_POLL_MS * 2 ** reads);
}
