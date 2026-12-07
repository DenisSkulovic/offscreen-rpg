import { QueryClient } from '@tanstack/react-query';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  type StorySnapshot,
  storyKeys,
  storyViewOptions,
} from '../src/queries';
import { API, OWNER, problem, publication, STORY, view } from './fixtures';
import { server } from './server';

const options = storyViewOptions(OWNER, STORY);
const key = storyKeys.story(OWNER, STORY);

/** Runs the query function directly, so two reads can overlap. */
function issue(client: QueryClient) {
  const run = options.queryFn as (context: {
    client: QueryClient;
    signal: AbortSignal;
  }) => Promise<StorySnapshot>;
  return run({ client, signal: new AbortController().signal }).then(
    (snapshot) => {
      client.setQueryData(key, snapshot);
      return snapshot;
    },
  );
}

/** Answers each request in issue order, after its own delay. */
function answers(...list: [number, () => Response][]) {
  server.use(
    http.get(API, async () => {
      const [wait, respond] = list.shift()!;
      await delay(wait);
      return respond();
    }),
  );
}

const ok = (version: string, n: number) => () =>
  HttpResponse.json(view(version, publication(n, `passage ${n}`)));

const arrival = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('story snapshot ordering', () => {
  it('does not apply a slower earlier read over a later one', async () => {
    // The later issue has the "smaller" version: versions are never ordered.
    answers([80, ok('f', 1)], [0, ok('a', 2)]);
    const client = new QueryClient();
    const slow = issue(client);
    await arrival();
    const fast = issue(client);
    await Promise.all([slow, fast]);
    expect(client.getQueryData(key)).toMatchObject({
      view: { version: 'a'.repeat(64) },
    });
  });

  it('drops a response issued before the refusal watermark', async () => {
    answers(
      [0, ok('a', 1)],
      // The refusal resolves while a later-issued read is still under way.
      [30, () => problem(404, 'not_available')],
      [90, ok('b', 2)],
      [0, ok('c', 3)],
    );
    const client = new QueryClient();
    await issue(client);
    const refused = issue(client);
    await arrival();
    const late = issue(client);
    await Promise.all([refused, late]);
    expect(client.getQueryData(key)).toEqual({ kind: 'refused' });

    // A fresh guarded read restores authorized content.
    await issue(client);
    expect(client.getQueryData(key)).toMatchObject({ kind: 'story' });
  });
});
