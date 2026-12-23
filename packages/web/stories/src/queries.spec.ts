import { http, HttpResponse } from 'msw';
import { QueryClient } from '@tanstack/react-query';
import type { StartState } from '@offscreen/story-play/schemas';
import { describe, expect, it } from 'vitest';
import { id, OWNER_TAG, refusal } from '../test/fixtures/api';
import { server } from '../test/server';
import {
  postRetry,
  postStart,
  referenceCatalogueOptions,
  startStateOptions,
  storyListQueryOptions,
} from './queries';

const client = () =>
  new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });

describe('the story list read', () => {
  it.each([
    ['a server failure', () => refusal(503, 'unavailable'), 2],
    ['a transport failure', () => HttpResponse.error(), 2],
    ['a refusal', () => new HttpResponse(null, { status: 404 }), 1],
    ['a malformed body', () => HttpResponse.json({ view: 'begin' }), 1],
  ])(
    'STW-5 fails on %s after its attempts',
    async (...[, answer, attempts]) => {
      let calls = 0;
      server.use(
        http.get('*/api/stories', () => {
          calls += 1;
          return answer();
        }),
      );
      await expect(
        client().infiniteQuery(storyListQueryOptions(OWNER_TAG)),
      ).rejects.toBeInstanceOf(Error);
      expect(calls).toBe(attempts);
    },
  );
});

/** The interval the options choose after `answers` answers of `state`. */
function intervalAfter(answers: number, state: StartState, failed = false) {
  const options = startStateOptions(OWNER_TAG, id(9));
  const queries = new QueryClient();
  for (let answer = 0; answer < answers; answer += 1) {
    queries.setQueryData(options.queryKey, state);
  }
  const query = queries.getQueryCache().find({ queryKey: options.queryKey });
  if (failed) {
    query?.setState({ status: 'error' });
  }
  const { refetchInterval } = options;
  if (!query || typeof refetchInterval !== 'function') {
    throw new Error('expected a cached start and a computed interval');
  }
  // The cached query's key type lacks the tag the option's parameter names.
  return Reflect.apply(refetchInterval, undefined, [query]) as unknown;
}

describe('the start state read', () => {
  it('STW-26 backs off to a bound while being started, and stops at a final state or a failed read', () => {
    const writing: StartState = { state: 'being_started', storyId: id(3) };
    expect(intervalAfter(1, writing)).toBe(4_000);
    expect(intervalAfter(2, writing)).toBe(8_000);
    expect(intervalAfter(3, writing)).toBe(15_000);
    expect(intervalAfter(1, { state: 'playable', storyId: id(3) })).toBe(false);
    expect(intervalAfter(1, writing, true)).toBe(false);
    expect(
      startStateOptions(OWNER_TAG, id(9)).refetchIntervalInBackground,
    ).toBe(false);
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
        return HttpResponse.json({ state: 'playable', storyId: id(3) });
      }),
    );
    const input = {
      clientKey: id(9),
      mode: 'live' as const,
      maximum: '1',
      prompt: 'Fish',
    };
    await expect(postStart(OWNER_TAG, input)).resolves.toMatchObject({
      state: 'playable',
    });
    expect(seen).toEqual([OWNER_TAG, input]);
  });

  it('STW-24 a retry names the story and the attempt and sends the maximum', async () => {
    const seen: unknown[] = [];
    server.use(
      http.post('*/api/stories/:s/attempts/:a/retry', async (info) => {
        seen.push(info.params, await info.request.json());
        return HttpResponse.json({});
      }),
    );
    await postRetry(OWNER_TAG, id(3), id(4), '1000');
    expect(seen).toMatchObject([{ s: id(3), a: id(4) }, { maximum: '1000' }]);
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
    await client().infiniteQuery({
      ...referenceCatalogueOptions(OWNER_TAG, 'shared'),
      pages: 2,
    });
    expect(asked).toEqual([
      '?usableAsStoryReference=true&scope=shared',
      '?usableAsStoryReference=true&scope=shared&cursor=n',
    ]);
  });
});
