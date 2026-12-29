import {
  dehydrate,
  hydrate,
  InfiniteQueryObserver,
  QueryClient,
} from '@tanstack/react-query';
import type { StartState, StoryPage } from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';
import { describe, expect, it } from 'vitest';
import { id, story } from '../test/fixtures/api';
import { isPassingFailure, listPollDelay, startPollDelay } from './start-poll';

/** A read of a start that was answered this often. */
function answered(data: StartState, answers: number) {
  const queries = new QueryClient();
  const queryKey = ['start'];
  for (let answer = 0; answer < answers; answer += 1) {
    queries.setQueryData(queryKey, data);
  }
  const state = queries.getQueryState<StartState>(queryKey);
  if (!state) {
    throw new Error('the start was not read');
  }
  return { state };
}

describe('the reading of a start', () => {
  it('STW-26 is followed at growing intervals up to a bound while it is being written', () => {
    const writing: StartState = { state: 'being_started', storyId: 'a' };
    expect(startPollDelay(answered(writing, 1))).toBe(1000);
    expect(startPollDelay(answered(writing, 9))).toBe(15_000);
  });

  it('STW-82 goes on after a passing failure only', () => {
    expect(isPassingFailure(new ApiError(503, 'unavailable'))).toBe(true);
    expect(isPassingFailure(new ApiError(404, 'not_found'))).toBe(false);
  });
});

/** A list of one story that is being written, with a further page. */
const moving: StoryPage = {
  items: [story(1, 'Tides', 'being_started')],
  next: id(9),
};

describe('the reading of the list', () => {
  const queryKey = ['list'];
  const data = { pages: [moving], pageParams: [undefined] };

  function delay(queries: QueryClient) {
    const query = queries.getQueryCache().find({ queryKey });
    if (!query) {
      throw new Error('the list was not read');
    }
    // The same object each time, as the counts are kept by it.
    return Reflect.apply(listPollDelay, undefined, [query]) as unknown;
  }

  it('STW-140 goes on backing off after a new server render', () => {
    const queries = new QueryClient();
    queries.setQueryData(queryKey, data);
    const query = queries.getQueryCache().find({ queryKey });
    // Read five times while nothing moved, then rendered anew by the server.
    const atRest = { ...data, pages: [{ items: [story(1)] }] };
    for (let read = 0; read < 5; read += 1) {
      queries.setQueryData(queryKey, atRest);
    }
    expect(delay(queries)).toBe(false);
    const server = new QueryClient();
    server.setQueryData(queryKey, data, { updatedAt: Date.now() + 1000 });
    hydrate(queries, dehydrate(server));
    expect(query?.state.dataUpdateCount).toBe(1);
    expect(delay(queries)).toBe(2000);
    queries.setQueryData(queryKey, { ...data, pageParams: [null] });
    queries.setQueryData(queryKey, data);
    expect(delay(queries)).toBe(4000);
  });

  it('STW-140 does not read while a further page has failed', async () => {
    const queries = new QueryClient();
    const observer = new InfiniteQueryObserver(queries, {
      queryKey,
      queryFn: ({ pageParam }) =>
        pageParam
          ? Promise.reject(new ApiError(503, 'unavailable'))
          : Promise.resolve(moving),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (last: StoryPage) => last.next,
      retry: false,
    });
    const stop = observer.subscribe(() => undefined);
    await observer.refetch();
    expect(delay(queries)).toBeGreaterThan(0);
    await observer.fetchNextPage();
    expect(delay(queries)).toBe(false);
    stop();
  });
});
