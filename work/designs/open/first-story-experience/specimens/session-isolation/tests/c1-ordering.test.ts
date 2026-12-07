/* eslint-disable -- disposable investigation specimen, not product source */
// Experiment C1: same-key coordination through native QueryClient paths, never by calling queryFn.
import { QueryClient, QueryObserver, queryOptions } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as incumbent from '@repo/packages/web/story-play/src/queries';
import { OWNER, STORY, publication, view } from '@repo/packages/web/story-play/test/fixtures';
import * as candidate from '../candidate/queries';
import * as unchecked from '../candidate/queries.no-signal-check';
import { wire } from './wire';

/** No gate and no signal check: only what Query itself does. */
const bare = {
  storyViewOptions: (ownerTag: string, storyId: string) =>
    queryOptions({
      queryKey: incumbent.storyKeys.story(ownerTag, storyId),
      staleTime: 30_000,
      queryFn: async ({ signal }) => {
        const response = await fetch(`/api/stories/${storyId}`, { signal, headers: {} });
        return { kind: 'story' as const, view: await response.json() };
      },
    }),
};

const key = incumbent.storyKeys.story(OWNER, STORY);
const ok = (v: string) => view(v, publication(1, v));

describe.each([
  ['incumbent gate', incumbent],
  ['candidate (signal check)', candidate],
  ['bare native', bare],
  ['mutation witness: no signal check', unchecked],
] as const)('C1 %s', (label, mod) => {
  const clients: QueryClient[] = [];
  afterEach(() => clients.splice(0).forEach((c) => c.clear()));
  const setup = (net = wire(), initial = false) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    clients.push(client);
    const options = { ...(mod.storyViewOptions(OWNER, STORY) as any), retry: false };
    if (initial) client.setQueryData(key, { kind: 'story', view: ok('i') });
    const observe = () => new QueryObserver(client, options).subscribe(() => {});
    return { client, options, net, observe };
  };
  const shown = (client: QueryClient) =>
    (client.getQueryData(key) as any)?.view?.version?.[0] ?? (client.getQueryData(key) as any)?.kind;
  const report = (name: string, t: ReturnType<typeof setup>) =>
    console.log(
      `OBSERVED [${label}] ${name}: ${JSON.stringify({
        requests: t.net.calls.length,
        aborted: t.net.calls.map((c) => c.signal?.aborted ?? false),
        cache: shown(t.client),
      })}`,
    );
  const answer = (c: { ok(b: unknown): Promise<void> }, v: string) => c.ok(ok(v));

  it('two observers of one key', async () => {
    const t = setup();
    t.observe();
    t.observe();
    await answer(await t.net.next('GET', STORY), 'a');
    report('observers', t);
    expect(t.net.calls).toHaveLength(1);
  });

  it('two concurrent fetchQuery calls', async () => {
    const t = setup();
    const both = Promise.all([t.client.fetchQuery(t.options), t.client.fetchQuery(t.options)]);
    await answer(await t.net.next('GET', STORY), 'a');
    await both;
    report('fetchQuery x2', t);
    expect(t.net.calls).toHaveLength(1);
  });

  it('refetch while the initial read is pending', async () => {
    const t = setup();
    t.observe();
    await t.net.next('GET', STORY);
    void t.client.refetchQueries({ queryKey: key });
    await answer(t.net.calls[0]!, 'a');
    report('refetch/initial', t);
    expect(t.net.calls).toHaveLength(1);
  });

  for (const trigger of ['refetchQueries', 'invalidateQueries'] as const) {
    it(`${trigger} while a read is pending over cached data`, async () => {
      const t = setup(wire(), true);
      t.observe();
      void t.client.refetchQueries({ queryKey: key });
      const first = await t.net.next('GET', STORY);
      void t.client[trigger]({ queryKey: key });
      const second = await t.net.next('GET', STORY, 1);
      await answer(second, 'b');
      await answer(first, 'a');
      report(`${trigger}/cached`, t);
      expect(first.signal!.aborted).toBe(true);
      expect(shown(t.client)).toBe('b');
    });
  }

  it('(observation) invalidation while the first read has no data yet', async () => {
    const t = setup();
    t.observe();
    await t.net.next('GET', STORY);
    void t.client.invalidateQueries({ queryKey: key });
    await answer(t.net.calls[0]!, 'a');
    report('invalidate/initial reuses the pre-invalidation read', t);
  });

  it('cancel, then a fresh read', async () => {
    const t = setup(wire(), true);
    const first = t.client.fetchQuery({ ...t.options, staleTime: 0 }).catch(() => {});
    const old = await t.net.next('GET', STORY);
    await t.client.cancelQueries({ queryKey: key });
    void t.client.fetchQuery({ ...t.options, staleTime: 0 });
    await answer(await t.net.next('GET', STORY, 1), 'b');
    await answer(old, 'a');
    await first;
    report('cancel+fresh', t);
    expect(shown(t.client)).toBe('b');
  });

  for (const late of ['success', '404'] as const) {
    it(`cancelled transport still answers a late ${late}`, async () => {
      const t = setup(wire({ honourAbort: false }), true);
      void t.client.fetchQuery({ ...t.options, staleTime: 0 }).catch(() => {});
      const old = await t.net.next('GET', STORY);
      await t.client.cancelQueries({ queryKey: key });
      void t.client.fetchQuery({ ...t.options, staleTime: 0 });
      await answer(await t.net.next('GET', STORY, 1), 'b');
      if (late === 'success') await answer(old, 'a');
      else await old.fail(404, 'not_available');
      report(`late ${late} from a cancelled read`, t);
      expect(shown(t.client)).toBe('b');
    });
  }
});

// The bare variant has no 404 handling, so its "late 404" row only shows what the cache accepts.
vi.setConfig({ testTimeout: 5000 });
