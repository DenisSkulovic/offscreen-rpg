import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { id, OWNER_TAG, steps, STORY } from '../test/fixtures/evidence';
import { server } from '../test/server';
import { changesOptions, evidenceKey, stepsOptions } from './queries';

function record(answer: () => Response) {
  const asked: { method: string; path: string; headers: string[] }[] = [];
  server.use(
    http.get('*/api/dev/stories/*', ({ request }) => {
      const url = new URL(request.url);
      asked.push({
        method: request.method,
        path: url.pathname + url.search,
        headers: [...request.headers.values()],
      });
      return answer();
    }),
  );
  return asked;
}

describe('inspection reads', () => {
  it('SWB-5 keys every read under the feature, the owner and the story', () => {
    const base = ['story-workbench', OWNER_TAG, 'evidence', STORY];
    expect(evidenceKey(OWNER_TAG, STORY)).toEqual(base);
    expect(stepsOptions(OWNER_TAG, STORY).queryKey).toEqual([...base, 'steps']);
    expect(changesOptions(OWNER_TAG, STORY, 2).queryKey).toEqual([
      ...base,
      'changes',
      2,
    ]);
  });

  it('SWB-3 reads the steps of the story as this owner', async () => {
    const asked = record(() => HttpResponse.json(steps('one')));
    await expect(
      new QueryClient().query(stepsOptions(OWNER_TAG, 'a/b')),
    ).resolves.toEqual(steps('one'));
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      method: 'GET',
      path: '/api/dev/stories/a%2Fb/steps',
    });
    expect(asked[0]?.headers).toContain(OWNER_TAG);
  });

  it('SWB-12 refuses a body the steps schema rejects', async () => {
    record(() => HttpResponse.json([{ stepId: id(1) }]));
    await expect(
      new QueryClient().query(stepsOptions(OWNER_TAG, STORY)),
    ).rejects.toBeDefined();
  });

  it('SWB-32 reads the changes of a passage a page at a time', async () => {
    const asked = record(() =>
      HttpResponse.json({ items: [], next: 'after 1' }),
    );
    const options = changesOptions(OWNER_TAG, STORY, 2);
    await new QueryClient().infiniteQuery({ ...options, pages: 2 });
    expect(asked.map((one) => one.path)).toEqual([
      `/api/dev/stories/${STORY}/passages/2/changes`,
      `/api/dev/stories/${STORY}/passages/2/changes?cursor=after+1`,
    ]);
    expect(asked[0]?.headers).toContain(OWNER_TAG);
  });

  it('SWB-23 reads nothing while there is no passage', () => {
    const asked = record(() => HttpResponse.json({ items: [] }));
    const watching = new InfiniteQueryObserver(
      new QueryClient(),
      changesOptions(OWNER_TAG, STORY, null),
    );
    const stop = watching.subscribe(() => undefined);
    expect(watching.getCurrentResult().fetchStatus).toBe('idle');
    expect(asked).toEqual([]);
    stop();
  });

  it('SWB-23 keeps nothing once a read is no longer watched', async () => {
    record(() => HttpResponse.json(steps('one')));
    const client = new QueryClient();
    await client.query(stepsOptions(OWNER_TAG, STORY));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });
});
