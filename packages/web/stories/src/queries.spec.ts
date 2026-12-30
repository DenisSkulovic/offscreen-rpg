import { http, HttpResponse } from 'msw';
import {
  onlineManager,
  QueryClient,
  QueryObserver,
} from '@tanstack/react-query';
import { ApiError } from '@offscreen/web-http';
import type { StartState, StorySummary } from '@offscreen/story-play/schemas';
import { describe, expect, it, vi } from 'vitest';
import {
  accepted,
  id,
  OWNER_TAG,
  offers,
  recordRequests,
  story,
} from '../test/fixtures/api';
import { server } from '../test/server';
import {
  postRetry,
  postStart,
  referenceCatalogueOptions,
  startOfferOptions,
  startStateOptions,
  storyListOptions,
} from './queries';

/** The interval the options choose after `answers` answers of `state`. */
function intervalAfter(answers: number, state: StartState, error?: ApiError) {
  const options = startStateOptions(OWNER_TAG, id(9));
  const queries = new QueryClient();
  for (let answer = 0; answer < answers; answer += 1) {
    queries.setQueryData(options.queryKey, state);
  }
  const query = queries.getQueryCache().find({ queryKey: options.queryKey });
  if (error) {
    query?.setState({ status: 'error', error });
  }
  const { refetchInterval } = options;
  if (!query || typeof refetchInterval !== 'function') {
    throw new Error('expected a cached start and a computed interval');
  }
  // The cached query's key type lacks the tag the option's parameter names.
  return Reflect.apply(refetchInterval, undefined, [query]) as unknown;
}

describe('the start state read', () => {
  it('STW-26 backs off to a bound while being started, and stops at a final state', () => {
    const writing: StartState = { state: 'being_started', storyId: id(3) };
    expect([1, 2, 3, 4, 5, 6].map((n) => intervalAfter(n, writing))).toEqual([
      1_000, 2_000, 4_000, 8_000, 15_000, 15_000,
    ]);
    expect(intervalAfter(1, { state: 'playable', storyId: id(3) })).toBe(false);
    expect(
      startStateOptions(OWNER_TAG, id(9)).refetchIntervalInBackground,
    ).toBe(false);
  });

  it('STW-98 STW-26 reads a setup that is being written again, and stops once it waits', () => {
    const writing: StartState = { state: 'being_set_up', storyId: id(3) };
    expect(intervalAfter(1, writing)).toBe(1_000);
    expect(intervalAfter(1, { state: 'set_up', storyId: id(3) })).toBe(false);
  });

  it.each([
    ['being written', { state: 'being_started', storyId: id(3) }],
    ['failed before its retry', { state: 'failed', storyId: id(3) }],
  ] as const)(
    'STW-82 goes on after a read that failed for a passing reason, its start last %s',
    (_name, state) => {
      const failure = new ApiError(503, 'unavailable');
      expect(intervalAfter(1, state, failure)).toBeGreaterThanOrEqual(500);
    },
  );

  it('STW-82 STW-26 backs off over failed reads of a start never answered', async () => {
    server.use(
      http.get('*/api/stories/starts/:clientKey', () => HttpResponse.error()),
    );
    const queries = new QueryClient();
    const options = startStateOptions(OWNER_TAG, id(9));
    const intervalAfterFailure = async () => {
      await queries.query(options).catch(() => undefined);
      const query = queries
        .getQueryCache()
        .find({ queryKey: options.queryKey });
      const { refetchInterval } = options;
      if (!query || typeof refetchInterval !== 'function') {
        throw new Error('expected a cached start and a computed interval');
      }
      return Reflect.apply(refetchInterval, undefined, [query]) as unknown;
    };
    expect(await intervalAfterFailure()).toBe(1_000);
    expect(await intervalAfterFailure()).toBe(2_000);
  });

  it('STW-82 a refused read is not followed by another', () => {
    const writing: StartState = { state: 'being_started', storyId: id(3) };
    const refused = new ApiError(404, 'not_found');
    expect(intervalAfter(1, writing, refused)).toBe(false);
  });
});

it('STW-26 begins its intervals again when a failed start is being written once more', () => {
  const options = startStateOptions(OWNER_TAG, id(9));
  const queries = new QueryClient();
  const intervalOnce = (state: StartState) => {
    queries.setQueryData(options.queryKey, state);
    const query = queries.getQueryCache().find({ queryKey: options.queryKey });
    const { refetchInterval } = options;
    if (!query || typeof refetchInterval !== 'function') {
      throw new Error('expected a cached start and a computed interval');
    }
    return Reflect.apply(refetchInterval, undefined, [query]) as unknown;
  };
  const writing: StartState = { state: 'being_started', storyId: id(3) };
  const failed: StartState = { state: 'failed', storyId: id(3) };
  expect([writing, writing, writing, failed].map(intervalOnce)).toEqual([
    1_000,
    2_000,
    4_000,
    false,
  ]);
  expect([writing, writing].map(intervalOnce)).toEqual([1_000, 2_000]);
});

it('STW-26 reads a start once more when the connection is back', async () => {
  const asked = recordRequests();
  server.use(
    http.get('*/api/stories/starts/:clientKey', () =>
      HttpResponse.json({ state: 'not_found' }),
    ),
  );
  const queries = new QueryClient();
  queries.mount();
  const stop = new QueryObserver(
    queries,
    startStateOptions(OWNER_TAG, id(9)),
  ).subscribe(() => undefined);
  try {
    await vi.waitFor(() => {
      expect(queries.isFetching()).toBe(0);
      expect(asked).toHaveLength(1);
    });
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await vi.waitFor(() => {
      expect(queries.isFetching()).toBe(0);
      expect(asked).toHaveLength(2);
    });
  } finally {
    onlineManager.setOnline(true);
    stop();
    queries.unmount();
  }
});

describe('the addresses of the reads', () => {
  it('STW-7 the list goes on with the server cursor, encoded', async () => {
    const asked = recordRequests();
    server.use(
      http.get('*/api/stories', ({ request }) =>
        HttpResponse.json({
          items: [],
          ...(!request.url.includes('cursor') && { next: 'a+b/=' }),
        }),
      ),
    );
    await new QueryClient().infiniteQuery({
      ...storyListOptions(OWNER_TAG),
      pages: 2,
    });
    expect(asked).toEqual(['/api/stories', '/api/stories?cursor=a%2Bb%2F%3D']);
  });

  it('STW-20 STW-72 a client key and a mode stay inside their part of the address', async () => {
    const asked = recordRequests();
    server.use(
      http.get('*/api/stories/starts/*', () =>
        HttpResponse.json({ state: 'not_found' }),
      ),
      http.get('*/api/stories/start-offer', () => HttpResponse.json({})),
    );
    const queries = new QueryClient();
    await queries.query(startStateOptions(OWNER_TAG, 'a/b?c'));
    await queries.query(startOfferOptions(OWNER_TAG, 'scripted'));
    expect(asked).toEqual([
      '/api/stories/starts/a%2Fb%3Fc',
      '/api/stories/start-offer?mode=scripted',
    ]);
  });

  it('STW-142 an offer refused for money is an answer, and a mode that is not offered a failure', async () => {
    server.use(offers('allowance_used_up', false));
    const queries = new QueryClient();
    await expect(
      queries.query(startOfferOptions(OWNER_TAG, 'live')),
    ).resolves.toEqual({ refusal: 'allowance_used_up' });
    await expect(
      queries.query(startOfferOptions(OWNER_TAG, 'scripted')),
    ).rejects.toBeInstanceOf(ApiError);
  });

  it('STW-143 a start offer is read again whenever it is looked at again, however fresh', async () => {
    const asked = recordRequests();
    server.use(offers(true, false));
    const queries = new QueryClient({
      defaultOptions: { queries: { staleTime: 60_000 } },
    });
    const options = startOfferOptions(OWNER_TAG, 'live');
    await expect(queries.query(options)).resolves.toEqual({ refusal: null });
    const stop = new QueryObserver(queries, options).subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(asked).toHaveLength(2);
    });
    stop();
  });
});

describe('the commands', () => {
  it('STW-16 a start is one POST of its input for this session', async () => {
    const seen: unknown[] = [];
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        seen.push(
          request.headers.get('x-offscreen-owner'),
          await request.json(),
        );
        return accepted();
      }),
    );
    const input = {
      clientKey: id(9),
      mode: 'live' as const,
      prompt: 'Fish',
    };
    await expect(postStart(OWNER_TAG, input)).resolves.toMatchObject({
      state: 'playable',
    });
    expect(seen).toEqual([OWNER_TAG, input]);
  });

  it('STW-24 a retry names the story and the attempt and sends nothing else', async () => {
    const seen: unknown[] = [];
    server.use(
      http.post('*/api/stories/:s/attempts/:a/retry', async (info) => {
        seen.push(info.params, await info.request.text());
        return accepted({});
      }),
    );
    await postRetry(OWNER_TAG, id(3), { attemptId: id(4) });
    expect(seen).toMatchObject([{ s: id(3), a: id(4) }, '']);
  });

  it('STW-44 asks for the collections usable as references in one scope, then by cursor', async () => {
    const asked: string[] = [];
    server.use(
      http.get('*/api/collections', ({ request }) => {
        asked.push(new URL(request.url).search);
        return HttpResponse.json({
          items: [],
          ...(asked.length === 1 && { nextCursor: 'n' }),
        });
      }),
    );
    await new QueryClient().infiniteQuery({
      ...referenceCatalogueOptions(OWNER_TAG, 'shared'),
      pages: 2,
    });
    expect(asked).toEqual([
      '?usableAsStoryReference=true&scope=shared',
      '?usableAsStoryReference=true&scope=shared&cursor=n',
    ]);
  });
});

describe('the list of stories', () => {
  const options = storyListOptions(OWNER_TAG);
  /** The next interval after each read that found these stories, or that failed with `error`. */
  function watch() {
    const queries = new QueryClient();
    return (state: StorySummary['state'], error?: Error) => {
      queries.setQueryData(options.queryKey, {
        pages: [{ items: [story(1, 'Tides'), story(2, 'Bells', state)] }],
        pageParams: [undefined],
      });
      const query = queries
        .getQueryCache()
        .find({ queryKey: options.queryKey });
      const { refetchInterval } = options;
      if (!query || typeof refetchInterval !== 'function') {
        throw new Error('expected a cached list and a computed interval');
      }
      if (error) {
        query.setState({ status: 'error', error });
      }
      return Reflect.apply(refetchInterval, undefined, [query]) as unknown;
    };
  }

  it.each(['being_set_up', 'being_started'] as const)(
    'STW-140 is read again with bounded back-off while a story is %s',
    (state) => {
      const next = watch();
      expect([1, 2, 3, 4, 5, 6].map(() => next(state))).toEqual([
        2_000, 4_000, 8_000, 16_000, 30_000, 30_000,
      ]);
      expect(options.refetchIntervalInBackground).not.toBe(true);
    },
  );

  it.each(['set_up', 'setup_failed', 'opening_failed', 'playable'] as const)(
    'STW-140 is not read again where the story that moved is %s, and begins anew',
    (state) => {
      const next = watch();
      next('being_started');
      next('being_started');
      expect(next(state)).toBe(false);
      expect(next('being_started')).toBe(2_000);
    },
  );

  it('STW-140 goes on after a passing failure and stops at a refused read', () => {
    const next = watch();
    expect(next('being_started', new ApiError(503, 'unavailable'))).toBe(2_000);
    expect(next('being_started', new ApiError(404, 'not_found'))).toBe(false);
  });
});
