/* eslint-disable -- disposable investigation specimen, not product source */
// Experiments C2/C3: refusal across the real query keys and the real screens.
import { QueryClient, QueryClientProvider, InfiniteQueryObserver } from '@tanstack/react-query';
import { act, cleanup, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { JournalScreen } from '@repo/packages/web/story-play/src/screens/journal-screen';
import { NowScreen } from '@repo/packages/web/story-play/src/screens/now-screen';
import { PublicationScreen } from '@repo/packages/web/story-play/src/screens/publication-screen';
import * as queries from '@repo/packages/web/story-play/src/queries';
import { OWNER, STORY, publication, uuid, view } from '@repo/packages/web/story-play/test/fixtures';
import { FakeEventSource, flush, render, wire } from './wire';

const storyKey = queries.storyKeys.story(OWNER, STORY);
const historyKey = queries.storyKeys.publications(OWNER, STORY);
const COMMAND_KEY = `offscreen.command.userA.${STORY}`;
const page = (text: string, nextCursor?: string) => ({
  publications: [publication(1, text)],
  ...(nextCursor && { nextCursor }),
});

export function suite(label: string) {
  const observe = (name: string, value: unknown) =>
    console.log(`OBSERVED [${label}] ${name}: ${JSON.stringify(value)}`);

  function setup() {
    vi.stubGlobal('EventSource', FakeEventSource);
    const net = wire();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const show = (ui: React.ReactNode) => {
      cleanup();
      return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
    };
    const journal = () => show(<JournalScreen storyId={STORY} ownerTag={OWNER} />);
    const passage = () => show(<PublicationScreen storyId={STORY} sequence="1" ownerTag={OWNER} />);
    const now = (initial?: ReturnType<typeof view>) =>
      show(<NowScreen storyId={STORY} userId="userA" ownerTag={OWNER} initial={initial} />);
    /** A root story read issued through the real options, as any screen would. */
    const readStory = async () => {
      const issued = () => net.calls.filter((c) => c.method === 'GET' && c.url.endsWith(STORY));
      const before = issued().length;
      void client
        .fetchQuery({ ...queries.storyViewOptions(OWNER, STORY), staleTime: 0, retry: false })
        .catch(() => {});
      await vi.waitFor(() => expect(issued().length).toBeGreaterThan(before));
      return issued()[before]!;
    };
    const refuseRoot = async () => (await readStory()).fail(404, 'not_available');
    const restoreRoot = async (text = 'restored') => (await readStory()).ok(view('c', publication(2, text)));
    const privateInCache = () =>
      JSON.stringify(client.getQueryCache().findAll({ queryKey: historyKey }).map((q) => q.state.data)).includes('private');
    const visible = (text: string) => screen.queryByText(text) !== null;
    return { net, client, journal, passage, now, readStory, refuseRoot, restoreRoot, privateInCache, visible };
  }

  describe(`C2 ${label}`, () => {
    for (const [kind, mountIt, part] of [
      ['journal', 'journal', '/publications'],
      ['exact publication', 'passage', '/publications/1'],
    ] as const) {
      it(`1-3 root 404 while the ${kind} read is pending; its late success is discarded`, async () => {
        const t = setup();
        t[mountIt]();
        const pending = await t.net.next('GET', part);
        await t.refuseRoot();
        await pending.ok(kind === 'journal' ? page('private history') : publication(1, 'private history'));
        const seen = { visible: t.visible('private history'), cached: t.privateInCache(), aborted: pending.signal!.aborted };
        observe(`root 404, pending ${kind}`, seen);
        expect(seen.visible).toBe(false);
        expect(seen.cached).toBe(false);
      });
    }

    it('4-5 displayed history is concealed and an inactive cache cannot bring it back', async () => {
      const t = setup();
      t.journal();
      await (await t.net.next('GET', '/publications')).ok(page('private history'));
      await t.refuseRoot();
      expect(t.visible('private history')).toBe(false);
      await t.restoreRoot();
      t.journal();
      observe('journal active at refusal, restored story, remount shows old page before any new answer', t.visible('private history'));
      expect(t.visible('private history')).toBe(false);
    });

    it('6 a missing single publication does not revoke the story', async () => {
      const t = setup();
      await t.restoreRoot('still here');
      t.passage();
      await (await t.net.next('GET', '/publications/1')).fail(404, 'not_available');
      expect(screen.getByText('This passage is not available.')).toBeTruthy();
      expect((t.client.getQueryData(storyKey) as any).kind).toBe('story');
    });

    it('7-8 a fresh story read restores the story and nothing else', async () => {
      const t = setup();
      t.journal();
      await (await t.net.next('GET', '/publications')).ok(page('private history', 'c1'));
      await act(async () => screen.getByRole('button', { name: 'Load older' }).click());
      await (await t.net.next('GET', 'cursor=c1')).fail(404, 'not_available');
      expect(screen.getByText('This story is not available.')).toBeTruthy();
      const settled = t.net.calls.length;
      for (let i = 0; i < 5; i += 1) await flush();
      observe('requests started after a descendant refusal while the journal stays open', t.net.calls.length - settled);
      expect(t.net.calls.length).toBe(settled);
      cleanup();
      await t.restoreRoot();
      expect((t.client.getQueryData(storyKey) as any).kind).toBe('story');
      t.journal();
      observe('after restore, journal remount shows pre-refusal history from cache', t.visible('private history'));
      expect(t.visible('private history')).toBe(false);
    });

    it('9 a server payload read before the refusal does not restore it, even after the gc window', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const t = setup();
        t.now(view('a', publication(1, 'private passage')));
        await t.refuseRoot();
        cleanup();
        await act(async () => vi.advanceTimersByTimeAsync(6 * 60_000));
        t.now(view('a', publication(1, 'private passage')));
        const seen = t.visible('private passage');
        observe('NowScreen remount with old initialData 6 min after the refusal', { visible: seen });
        expect(seen).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it('10 a descendant refusal beats a story read already under way', async () => {
      const t = setup();
      t.journal();
      const history = await t.net.next('GET', '/publications');
      const story = await t.readStory();
      await history.fail(404, 'not_available');
      await story.ok(view('a', publication(1, 'private passage')));
      observe('story marker after the older story read answered', (t.client.getQueryData(storyKey) as any)?.kind);
      expect((t.client.getQueryData(storyKey) as any).kind).toBe('refused');
      expect(screen.getByText('This story is not available.')).toBeTruthy();
    });
  });

  describe(`C3 ${label}`, () => {
    const quote = {
      commandKey: uuid(101),
      quoteToken: 'q',
      phaseCaps: { continuation: '12000' },
      total: '12000',
      expiresAt: '2030-01-01T00:00:00.000Z',
    };
    async function click(t: ReturnType<typeof setup>) {
      t.now(view('a', publication(1, 'private passage')));
      await (await t.net.next('POST', '/quotes', 0)).ok(quote);
      await (await t.net.next('POST', '/quotes', 1)).ok(quote);
      await act(async () => screen.getByRole('button', { name: 'Open the door' }).click());
      return t.net.next('POST', '/quotes', 2);
    }

    it('a quote that arrives after a known story refusal starts no command', async () => {
      const t = setup();
      const fresh = await click(t);
      await t.refuseRoot();
      await fresh.ok(quote);
      observe('late quote after story refusal', {
        put: t.net.find('PUT', '/decisions').length,
        pointer: window.sessionStorage.getItem(COMMAND_KEY) !== null,
      });
      expect(t.net.find('PUT', '/decisions')).toHaveLength(0);
      expect(window.sessionStorage.getItem(COMMAND_KEY)).toBeNull();
    });

    it('a dispatched command with an unknown outcome keeps its pointer', async () => {
      const t = setup();
      await (await click(t)).ok(quote);
      const put = await t.net.next('PUT', '/decisions');
      await t.refuseRoot();
      await put.lose();
      await (await t.net.next('GET', '/operations')).fail(404, 'not_available');
      expect(window.sessionStorage.getItem(COMMAND_KEY)).not.toBeNull();
    });

    it('a stream frame cannot restore content; only a fresh guarded read can', async () => {
      const t = setup();
      t.now(view('a', publication(1, 'private passage')));
      const source = FakeEventSource.opened[0]!;
      await source.send({ type: 'ready', protocol: 1, tier: 'player', owner: OWNER, storyId: STORY });
      expect(source.closed).toBe(false);
      await t.refuseRoot();
      expect(source.closed).toBe(true);
      const before = t.net.calls.length;
      await source.send({ type: 'phase', phase: 'completed' }, true);
      const after = t.net.calls.slice(before);
      observe('queued frame after refusal', { reads: after.length, visible: t.visible('private passage') });
      for (const call of after) await call.fail(404, 'not_available');
      expect(t.visible('private passage')).toBe(false);
      await t.restoreRoot('authorized again');
      expect(t.visible('authorized again')).toBe(true);
      expect(t.visible('private passage')).toBe(false);
    });
  });

  it('(observation) what each native primitive does to an observed descendant', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    for (const primitive of ['cancelQueries', 'removeQueries', 'resetQueries'] as const) {
      const key = ['probe', primitive];
      let runs = 0;
      client.setQueryData(key, { pages: ['private page'], pageParams: [''] });
      const observer = new InfiniteQueryObserver(client, {
        queryKey: key,
        queryFn: () => ((runs += 1), new Promise<string>(() => {})),
        initialPageParam: '',
        getNextPageParam: () => 'next',
        staleTime: Infinity,
      });
      const stop = observer.subscribe(() => {});
      void observer.fetchNextPage();
      await flush();
      const before = runs;
      void client[primitive]({ queryKey: key });
      await flush();
      observe(primitive, {
        observerStillHasPrivatePage: JSON.stringify(observer.getCurrentResult().data ?? '').includes('private'),
        cacheStillHasIt: JSON.stringify(client.getQueryData(key) ?? '').includes('private'),
        newReadsStarted: runs - before,
      });
      stop();
    }
    client.clear();
  });
}
