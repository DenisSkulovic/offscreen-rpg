import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import {
  isStoryRefused,
  publicationPagesOptions,
  storyKeys,
  storyViewOptions,
} from '../src/queries';
import { API, OWNER, problem, publication, STORY, view } from './fixtures';
import { server } from './server';

const key = storyKeys.story(OWNER, STORY);
const options = { ...storyViewOptions(OWNER, STORY), retry: false };
const read = (client: QueryClient) =>
  client.query({ ...options, staleTime: 0 });

/** Answers each request in issue order, after its own delay. */
function answers(...list: [number, () => Response][]) {
  server.use(
    http.get(API, async () => {
      const next = list.shift();
      if (!next) {
        throw new Error('no answer left');
      }
      const [wait, respond] = next;
      await delay(wait);
      return respond();
    }),
  );
}

const ok = (version: string, n: number) => () =>
  HttpResponse.json(view(version, publication(n, `passage ${String(n)}`)));

const arrival = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('story reads', () => {
  it('SPW-40 does not apply a slower earlier read over a later one', async () => {
    // The later issue has the "smaller" version: versions are never ordered.
    answers([0, ok('e', 1)], [80, ok('f', 1)], [0, ok('a', 2)]);
    const client = new QueryClient();
    const stop = new QueryObserver(client, options).subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(client.getQueryData(key)).toBeDefined();
    });
    client.refetchQueries({ queryKey: key }).catch(() => undefined);
    await arrival();
    await client.invalidateQueries({ queryKey: key });
    await delay(120);
    expect(client.getQueryData(key)).toMatchObject({
      view: { version: 'a'.repeat(64) },
    });
    stop();
  });

  it('SPW-24 cancels the story read under way when its history is refused', async () => {
    answers([0, ok('a', 1)], [60, ok('b', 2)], [0, ok('c', 3)]);
    server.use(
      http.get(`${API}/publications`, () => problem(404, 'not_available')),
    );
    const client = new QueryClient();
    await read(client);
    const late = read(client).catch(() => undefined);
    await arrival();
    // The refusal removes its own history entry, so this imperative read ends cancelled.
    await client
      .infiniteQuery(publicationPagesOptions(OWNER, STORY))
      .catch(() => undefined);
    await late;
    await delay(80);
    expect(client.getQueryData(key)).toEqual({ kind: 'refused' });
    expect(isStoryRefused(client, OWNER, STORY)).toBe(true);

    // A fresh guarded read restores authorized content and forgets the refusal.
    await read(client);
    expect(client.getQueryData(key)).toMatchObject({ kind: 'story' });
    expect(isStoryRefused(client, OWNER, STORY)).toBe(false);
  });

  it('SPW-24 drops the history with the story and keeps only the marker', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answers([0, () => problem(404, 'not_available')]);
    const client = new QueryClient();
    client.setQueryData(storyKeys.publications(OWNER, STORY), {
      pages: [],
      pageParams: [],
    });
    await read(client);
    expect(
      client.getQueryData(storyKeys.publications(OWNER, STORY)),
    ).toBeUndefined();
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(client.getQueryData(key)).toBeUndefined();
    expect(isStoryRefused(client, OWNER, STORY)).toBe(true);
    client.clear();
    vi.useRealTimers();
  });
});
