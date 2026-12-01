import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { makeCampaign } from '@/src/test/campaign-fixtures';
import { PlayScene } from './view';
import type * as NavigationModule from 'next/navigation';
import type * as SettingsModule from './campaign-settings';
import type * as CampaignPlayModule from './ui/campaign-play';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { makeStorySnapshot, fixtureIds } from '@/src/test/story-fixtures';
import { queryKeys } from '@/src/shared/api/query-keys';
import { OwnerFenceContext, useWebOwner } from '@/src/shared/api/web-owner';
import {
  deferred,
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
} from '@/src/test/web-owner-fixture';
import { pendingStoryRefetchMs } from '@/src/shared/api/story-pending-refresh';
import { playStorySnapshotQueryOptions } from '@/src/shared/api/story-snapshot-query';
import {
  setStoryUpdateEventSourceFactoryForTests,
  type StoryUpdateEventSource,
} from '@/src/shared/api/story-update-stream';
const settingsProbe = vi.hoisted(() => ({
  custody: null as null | {
    command: { send: (route?: string, body?: unknown) => void };
  },
}));
// Thin wrapper over the REAL content: records the custody a pre-refusal render received.
vi.mock('./campaign-settings', async (importOriginal) => {
  const actual = await importOriginal<typeof SettingsModule>();
  const React = await import('react');
  return {
    ...actual,
    CampaignSettingsContent: (
      props: Parameters<typeof actual.CampaignSettingsContent>[0],
    ) => {
      settingsProbe.custody = props.custody;
      return React.createElement(actual.CampaignSettingsContent, props);
    },
  };
});

const navProbe = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof NavigationModule>()),
  useRouter: () => ({
    push: (to: string) => void navProbe.calls.push(`push:${to}`),
    replace: (to: string) => void navProbe.calls.push(`replace:${to}`),
  }),
}));
const campaignProbe = vi.hoisted(() => ({
  command: null as null | { send: (route?: string, body?: unknown) => void },
}));
vi.mock('./ui/campaign-play', async (importOriginal) => {
  const actual = await importOriginal<typeof CampaignPlayModule>();
  const React = await import('react');
  return {
    ...actual,
    CampaignPlayContent: (
      props: Parameters<typeof actual.CampaignPlayContent>[0],
    ) => {
      campaignProbe.command = props.command;
      return React.createElement(actual.CampaignPlayContent, props);
    },
  };
});

vi.mock('@/src/features/session/session-refresh', () => ({
  SessionRefresh: () => null,
}));

import { useStoryLiveUpdates } from './use-story-live-updates';

function requireSource(): FakeEventSource {
  const source = FakeEventSource.instances[0];
  expect(source).toBeDefined();
  if (!source) {
    throw new Error('expected FakeEventSource instance');
  }
  return source;
}

class FakeEventSource implements StoryUpdateEventSource {
  static instances: FakeEventSource[] = [];
  listeners = new Map<string, Set<(event: MessageEvent<string>) => void>>();
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;

  constructor(public readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(
    type: string,
    listener: (event: MessageEvent<string>) => void,
  ) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(
    type: string,
    listener: (event: MessageEvent<string>) => void,
  ) {
    this.listeners.get(type)?.delete(listener);
  }

  close() {
    this.closed = true;
  }

  emitOpen() {
    this.onopen?.(new Event('open'));
  }

  emitError() {
    this.onerror?.(new Event('error'));
  }

  emitStoryUpdate(data: unknown) {
    const event = {
      data: JSON.stringify(data),
    } as MessageEvent<string>;
    for (const listener of this.listeners.get('story-update') ?? []) {
      listener(event);
    }
  }
}

const viewerId = 'viewer-test';
let gets = 0;
let puts = 0;
let meStatus = 200;
let meCalls: Array<{ url: string; ownerHeader: string | null }> = [];

afterEach(() => {
  vi.unstubAllGlobals();
  FakeEventSource.instances = [];
  navProbe.calls.length = 0;
  setStoryUpdateEventSourceFactoryForTests(null);
  gets = 0;
  puts = 0;
  meStatus = 200;
  meCalls = [];
});

function ActiveProbe({ storyId }: { storyId: string }) {
  const owner = useWebOwner();
  const live = useStoryLiveUpdates({ viewerId, storyId });
  const capture = useMemo(
    () => owner.fence.capture(),
    [owner.fence, owner.activation],
  );
  useQuery(
    playStorySnapshotQueryOptions(capture, viewerId, storyId, {
      liveStreamHealthy: live.healthy,
    }),
  );
  return (
    <div>
      <span data-testid="healthy">{String(live.healthy)}</span>
      <span data-testid="cadence">
        {String(pendingStoryRefetchMs(live.healthy))}
      </span>
    </div>
  );
}

function LivePlayProbe({ storyId }: { storyId: string }) {
  const owner = useWebOwner();
  // The data query needs an active capture; the bridge hook handles inactive itself.
  return owner.state === 'active' ? (
    <ActiveProbe storyId={storyId} />
  ) : (
    <span data-testid="inactive">{owner.state}</span>
  );
}

function mountLive() {
  setStoryUpdateEventSourceFactoryForTests((url) => new FakeEventSource(url));
  const owner = makeBoundOwner();
  const tag = owner.capture.ref.tag;
  const pending = makeStorySnapshot({
    canRespond: false,
    title: 'Pending live',
    interaction: null,
    resolution: { state: 'pending', evidence: 'committed', version: 1 },
  });
  owner.queryClient.setQueryData(
    queryKeys.storySnapshot(viewerId, pending.id),
    pending,
  );
  const f = makeFetchStub((call) => {
    if (call.url === '/api/web/v1/me') {
      meCalls.push({ url: call.url, ownerHeader: call.ownerHeader });
      return markedResponse(tag, { status: meStatus, body: {} });
    }
    expect(call.ownerHeader).toBe(tag);
    if (call.method === 'GET' && call.url === `/api/web/v1/stories/${fixtureIds.storyId}`) {
      gets += 1;
      return markedResponse(tag, {
        body: makeStorySnapshot({
          viewVersion: 4 + gets,
          title: `Scene ${gets}`,
          canRespond: false,
          interaction: null,
          resolution: { state: 'pending', evidence: 'committed', version: 1 },
        }),
      });
    }
    if (call.method === 'PUT') {
      puts += 1;
      return markedResponse(tag, { body: pending });
    }
    throw new Error(`unexpected request ${call.method} ${call.url}`);
  });
  vi.stubGlobal('fetch', f.stub);
  const view = render(
    <OwnerFenceContext.Provider value={owner.fence}>
      <QueryClientProvider client={owner.queryClient}>
        <LivePlayProbe storyId={pending.id} />
      </QueryClientProvider>
    </OwnerFenceContext.Provider>,
  );
  return { view, owner, calls: f.calls };
}

function hintFor(viewVersion: number, eventId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd') {
  return {
    eventId,
    storyId: fixtureIds.storyId,
    viewVersion,
    kind: 'committed-view',
  };
}

describe('useStoryLiveUpdates', () => {
  it('invalidates with one GET after a committed-view hint and uses 30s safety cadence', async () => {
    const { view } = mountLive();
    const source = requireSource();

    await act(async () => {
      source.emitOpen();
    });
    await waitFor(() => {
      expect(view.getByTestId('healthy').textContent).toBe('true');
      expect(view.getByTestId('cadence').textContent).toBe('30000');
    });
    await waitFor(() => {
      expect(gets).toBeGreaterThan(0);
    });
    const getsAfterOpen = gets;

    await act(async () => {
      source.emitStoryUpdate(hintFor(7));
    });
    await waitFor(() => {
      expect(gets).toBeGreaterThan(getsAfterOpen);
    });
    const getsAfterHint = gets;

    await act(async () => {
      source.emitStoryUpdate(hintFor(7));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(gets).toBe(getsAfterHint);
    expect(puts).toBe(0);
  });

  it('opens one stream with exactly one encoded ownerTag and no owner header on the stream', () => {
    const { owner } = mountLive();
    expect(FakeEventSource.instances).toHaveLength(1);
    const url = requireSource().url;
    expect(url).toBe(
      `/api/web/v1/stories/${fixtureIds.storyId}/updates?ownerTag=${encodeURIComponent(owner.capture.ref.tag)}`,
    );
    expect(url.split('ownerTag=')).toHaveLength(2);
  });

  it('does not invalidate from a foreign story hint and never POSTs (negative)', async () => {
    const { view } = mountLive();
    const source = requireSource();
    await act(async () => {
      source.emitOpen();
    });
    await waitFor(() => {
      expect(view.getByTestId('healthy').textContent).toBe('true');
    });
    const getsAfterOpen = gets;

    await act(async () => {
      source.emitStoryUpdate({
        ...hintFor(99, 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),
        storyId: '99999999-9999-4999-8999-999999999999',
      });
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(gets).toBe(getsAfterOpen);
    expect(puts).toBe(0);
  });

  it('on stream error revalidates the same tag and reopens only after resume with a new activation', async () => {
    const { view, owner } = mountLive();
    const first = requireSource();
    await act(async () => {
      first.emitOpen();
    });
    await waitFor(() => {
      expect(view.getByTestId('cadence').textContent).toBe('30000');
    });
    const activationBefore = owner.fence.activation;

    await act(async () => {
      first.emitError();
    });
    await waitFor(() => {
      expect(FakeEventSource.instances).toHaveLength(2);
    });
    expect(first.closed).toBe(true);
    expect(meCalls).toEqual([
      { url: '/api/web/v1/me', ownerHeader: owner.capture.ref.tag },
    ]);
    expect(owner.fence.getState()).toBe('active');
    expect(owner.fence.activation).toBeGreaterThan(activationBefore);
    expect(FakeEventSource.instances[1]!.url).toContain(
      `ownerTag=${encodeURIComponent(owner.capture.ref.tag)}`,
    );
  });

  it('does not reopen when revalidation is denied or unavailable (negative)', async () => {
    for (const status of [401, 503]) {
      FakeEventSource.instances = [];
      meStatus = status;
      meCalls = [];
      const { owner } = mountLive();
      const source = requireSource();
      await act(async () => {
        source.emitError();
      });
      await waitFor(() => {
        expect(meCalls).toHaveLength(1);
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(FakeEventSource.instances).toHaveLength(1);
      expect(owner.fence.getState()).toBe(status === 401 ? 'retired' : 'suspended');
      document.body.innerHTML = '';
    }
  });

  it('an old-activation stream hint cannot invalidate the resumed owner (negative)', async () => {
    const { view, owner } = mountLive();
    const first = requireSource();
    const oldListener = [...(first.listeners.get('story-update') ?? [])][0]!;
    await act(async () => {
      first.emitOpen();
    });
    await waitFor(() => {
      expect(view.getByTestId('healthy').textContent).toBe('true');
    });
    await act(async () => {
      owner.fence.suspend();
    });
    await act(async () => {
      owner.fence.resumeSame(owner.capture.ref.tag);
    });
    await waitFor(() => {
      expect(FakeEventSource.instances).toHaveLength(2);
    });
    expect(first.closed).toBe(true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const before = gets;
    await act(async () => {
      oldListener({ data: JSON.stringify(hintFor(50)) } as MessageEvent<string>);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(gets).toBe(before);
  });

  it('closes the stream and opens none while the owner is suspended (negative)', async () => {
    const { owner, view } = mountLive();
    const source = requireSource();
    await act(async () => {
      owner.fence.suspend();
    });
    expect(source.closed).toBe(true);
    await waitFor(() => {
      expect(view.getByTestId('inactive').textContent).toBe('suspended');
    });
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('stays suspended with no active probe after stream error and unavailable revalidation (negative)', async () => {
    meStatus = 503;
    const { view } = mountLive();
    const source = requireSource();
    await act(async () => {
      source.emitOpen();
    });
    await waitFor(() => {
      expect(view.getByTestId('cadence').textContent).toBe('30000');
    });

    await act(async () => {
      source.emitError();
    });
    await waitFor(() => {
      expect(view.getByTestId('inactive').textContent).toBe('suspended');
    });
  });

  it('closes the EventSource on unmount', () => {
    const { view } = mountLive();
    const source = requireSource();
    view.unmount();
    expect(source.closed).toBe(true);
  });
});


/* ---- actual PlayScene with real campaign/settings/preset/history hooks (PX-E1-09 T03) ---- */
const storyUrl = `/api/web/v1/stories/${fixtureIds.storyId}`;

function mountActualPlay(
  respond: (
    call: { url: string; method: string },
    tag: string,
  ) => Response | Promise<Response>,
) {
  setStoryUpdateEventSourceFactoryForTests((url) => new FakeEventSource(url));
  const owner = makeBoundOwner();
  const tag = owner.capture.ref.tag;
  const bodies: Array<string | undefined> = [];
  const f = makeFetchStub((call) => {
    if (call.url === '/api/web/v1/me') {
      return markedResponse(tag, { body: {} });
    }
    if (
      call.method === 'GET' &&
      (call.url.endsWith('/stories/presets') ||
        call.url.endsWith('/stories/presets/catalogue'))
    ) {
      return markedResponse(tag, { body: [] });
    }
    return respond(call, tag);
  });
  // The fixture records only method+URL; keep the request body beside each call index.
  const bodyStub = ((input: RequestInfo | URL, init?: RequestInit) => {
    const result = f.stub(input, init);
    bodies[f.calls.length - 1] =
      typeof init?.body === 'string' ? init.body : undefined;
    return result;
  }) as typeof fetch;
  vi.stubGlobal('fetch', bodyStub);
  const view = render(
    <OwnerFenceContext.Provider value={owner.fence}>
      <QueryClientProvider client={owner.queryClient}>
        <PlayScene viewerId={viewerId} storyId={fixtureIds.storyId} />
      </QueryClientProvider>
    </OwnerFenceContext.Provider>,
  );
  const bodyOf = (call: object): unknown => {
    const body = bodies[f.calls.indexOf(call as (typeof f.calls)[number])];
    return body === undefined ? undefined : JSON.parse(body);
  };
  return { view, owner, calls: f.calls, bodyOf };
}

const campaignScene = (viewVersion: number, title = 'Ashfall Approach') =>
  makeStorySnapshot({
    viewVersion,
    title,
    campaign: makeCampaign(),
  });

describe('actual PlayScene root refusal (real hooks and content)', () => {
  it('cached snapshot then 404 shows only the neutral Check; exact new GET commits then restores', async () => {
    const user = userEvent.setup();
    let mode: 'ok' | 'gone' | 'late' | 'recovered' = 'ok';
    const late = deferred<Response>();
    const { owner, calls } = mountActualPlay((call, tag) => {
      if (call.method === 'PUT') {
        return markedResponse(tag, { status: 500, body: {} });
      }
      if (call.url === storyUrl) {
        if (mode === 'ok') {
          return markedResponse(tag, { body: campaignScene(5) });
        }
        if (mode === 'gone') {
          return markedResponse(tag, { status: 404, body: {} });
        }
        if (mode === 'late') return late.promise;
        return markedResponse(tag, { body: campaignScene(9, 'Recovered scene') });
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('heading', { name: 'Ashfall Approach' });
    expect(
      screen.getByText('Save these settings for the next action'),
    ).toBeInTheDocument();
    const staleSave = screen.getByText('Save these settings for the next action');
    const staleCustody = settingsProbe.custody!;
    expect(staleCustody).not.toBeNull();

    mode = 'gone';
    await act(async () => {
      await owner.queryClient.refetchQueries({ queryKey: queryKeys.storySnapshot(viewerId, fixtureIds.storyId) });
    });
    const check = await screen.findByRole('button', { name: 'Check' });
    // No story, settings, Journal or technical DOM remains.
    expect(screen.queryByRole('heading', { name: 'Ashfall Approach' })).toBeNull();
    expect(screen.queryByText(/Save these settings/)).toBeNull();
    expect(screen.queryByText('Journal')).toBeNull();
    expect(screen.queryByText('Technical details')).toBeNull();

    // The actual stale closure from the pre-refusal render is refused: no PUT.
    const before = calls.length;
    act(() => {
      staleCustody.command.send('settings', { creative: {} });
    });
    await user.click(staleSave).catch(() => undefined);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(calls.slice(before).filter((c) => c.method !== 'GET')).toEqual([]);
    expect(calls.slice(before)).toEqual([]);

    // A late higher viewVersion from an old read cannot restore the view.
    mode = 'late';
    void owner.queryClient.refetchQueries({ queryKey: queryKeys.storySnapshot(viewerId, fixtureIds.storyId) });
    late.resolve(markedResponse(owner.capture.ref.tag, { body: campaignScene(20, 'Late scene') }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(screen.queryByRole('heading', { name: 'Late scene' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Check' })).toBeInTheDocument();

    // Exact new GET commits and only then shows.
    mode = 'recovered';
    await user.click(check.isConnected ? check : screen.getByRole('button', { name: 'Check' }));
    await screen.findByRole('heading', { name: 'Recovered scene' });
    expect(screen.queryByRole('button', { name: 'Check' })).toBeNull();
  });
});

describe('actual PlayScene hidden Journal mode (real hooks and content)', () => {
  it('issues no history read or command while Now is active and the Journal is hidden', async () => {
    const { calls } = mountActualPlay((call, tag) => {
      if (call.method === 'GET' && call.url === storyUrl) {
        return markedResponse(tag, { body: campaignScene(5) });
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('heading', { name: 'Ashfall Approach' });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
    expect(
      calls.filter((c) => /history|checkpoint|historical/.test(c.url)),
    ).toEqual([]);
  });
});

describe('actual PlayScene receipt custody (real hooks and content)', () => {
  const operationId = '44444444-4444-4444-8444-444444444444';
  const digest = 'ab'.repeat(32);
  const storageKey = `offscreen:resolution-intent:v1:${viewerId}:${fixtureIds.storyId}`;
  const seed = () =>
    sessionStorage.setItem(
      storageKey,
      JSON.stringify({
        version: 1,
        kind: 'resolution',
        viewerId,
        storyId: fixtureIds.storyId,
        operationId,
        endpoint: `/api/stories/${fixtureIds.storyId}/resolutions/${operationId}`,
        body: {
          expectedRevision: 1,
          submission: {
            interactionId: fixtureIds.interactionId,
            answer: { kind: 'choice.v1', optionId: 'walk' },
          },
        },
        requestDigest: digest,
        createdAt: Date.now(),
      }),
    );
  const receipt = (over: Record<string, unknown> = {}) => ({
    operationId,
    storyId: fixtureIds.storyId,
    state: 'settled',
    viewVersion: 5,
    resolutionVersion: 1,
    reason: null,
    recovery: null,
    requestDigest: digest,
    ...over,
  });
  afterEach(() => sessionStorage.clear());

  it('terminal receipt concurrent with a refused snapshot clears only the pointer; the gate stays closed', async () => {
    seed();
    const { calls } = mountActualPlay((call, tag) => {
      if (call.url.endsWith('/receipt')) {
        return markedResponse(tag, { body: receipt() });
      }
      if (call.url === storyUrl) {
        return markedResponse(tag, { status: 404, body: {} });
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('button', { name: 'Check' });
    await waitFor(() => expect(sessionStorage.getItem(storageKey)).toBeNull());
    expect(screen.getByRole('button', { name: 'Check' })).toBeInTheDocument();
    expect(screen.queryByText('Ashfall Approach')).toBeNull();
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([]);
  });

  it.each([
    ['wrong story', { storyId: '55555555-5555-4555-8555-555555555555' }],
    ['wrong operation', { operationId: '66666666-6666-4666-8666-666666666666' }],
    ['wrong digest', { requestDigest: 'cd'.repeat(32) }],
    ['nonterminal state', { state: 'processing' }],
  ])('a receipt with %s never clears the pointer (negative)', async (_n, over) => {
    seed();
    const { calls } = mountActualPlay((call, tag) => {
      if (call.url.endsWith('/receipt')) {
        return markedResponse(tag, { body: receipt(over) });
      }
      if (call.url === storyUrl) {
        // Cached/served snapshot has no resolution: that alone cannot clear.
        return markedResponse(tag, { body: makeStorySnapshot({ viewVersion: 6 }) });
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('button', { name: 'Check saved choice' });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(sessionStorage.getItem(storageKey)).not.toBeNull();
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([]);
  });
});

describe('actual PlayScene campaign command custody (real hooks and content)', () => {
  const offerB = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

  async function sendLostAction(
    user: ReturnType<typeof userEvent.setup>,
    puts: string[],
    mutate: (tag: string) => Response | Promise<Response>,
  ) {
    const mounted = mountActualPlay((call, tag) => {
      if (call.method === 'PUT') {
        puts.push(call.url);
        return mutate(tag);
      }
      if (call.url === storyUrl) {
        return markedResponse(tag, { body: campaignScene(5) });
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('button', { name: /Look around/ });
    await user.click(screen.getByRole('button', { name: /Look around/ }));
    await user.click(screen.getByRole('button', { name: /Approach the gate/ }));
    await screen.findByRole('button', { name: 'Retry the same request' });
    return mounted;
  }

  it('same-story offer A to B keeps the unresolved command; retry is the exact frozen request; same-tick retry sends once', async () => {
    const user = userEvent.setup();
    const puts: string[] = [];
    const { owner } = await sendLostAction(user, puts, (tag) =>
      markedResponse(tag, { status: 429, body: {} }),
    );
    expect(puts).toHaveLength(1);
    const frozenUrl = puts[0];

    // Same story, new offer id (B): refetch replaces offer A.
    const sceneB = makeStorySnapshot({
      viewVersion: 6,
      title: 'Ashfall Approach',
      campaign: makeCampaign({ offerId: offerB }),
    });
    owner.queryClient.setQueryData(
      queryKeys.storySnapshot(viewerId, fixtureIds.storyId),
      sceneB,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const retry = await screen.findByRole('button', {
      name: 'Retry the same request',
    });
    // Two same-tick activations produce one transport and the same operation id.
    act(() => {
      retry.click();
      retry.click();
    });
    await waitFor(() => expect(puts.length).toBeGreaterThanOrEqual(2));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(puts).toHaveLength(2);
    expect(puts[1]).toBe(frozenUrl);
  });

  it('feedback and exact retry survive when the offer disappears entirely', async () => {
    const user = userEvent.setup();
    const puts: string[] = [];
    const { owner } = await sendLostAction(user, puts, (tag) =>
      markedResponse(tag, { status: 429, body: {} }),
    );
    const noOffer = makeStorySnapshot({
      viewVersion: 6,
      title: 'Ashfall Approach',
      campaign: { ...makeCampaign(), offer: null },
    });
    owner.queryClient.setQueryData(
      queryKeys.storySnapshot(viewerId, fixtureIds.storyId),
      noOffer,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(
      await screen.findByRole('button', { name: 'Retry the same request' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Could not confirm the result/)).toBeInTheDocument();
  });
});

describe('actual PlayScene captured settings closure control', () => {
  it('the same captured send DOES PUT while the root gate is open (control for the refusal test)', async () => {
    const { calls } = mountActualPlay((call, tag) => {
      if (call.method === 'PUT') return markedResponse(tag, { status: 429, body: {} });
      if (call.url === storyUrl) return markedResponse(tag, { body: campaignScene(5) });
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('heading', { name: 'Ashfall Approach' });
    const custody = settingsProbe.custody!;
    act(() => {
      custody.command.send('settings', { creative: {} });
    });
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1),
    );
    expect(calls.find((c) => c.method === 'PUT')!.url).toMatch(
      /\/stories\/[^/]+\/settings\//,
    );
  });
});

describe('actual PlayScene story A to B (real hooks and content)', () => {
  const storyB = '99999999-9999-4999-8999-999999999999';
  const urlB = `/api/web/v1/stories/${storyB}`;
  const sceneB = () =>
    makeStorySnapshot({
      id: storyB,
      viewVersion: 5,
      title: 'Story B scene',
      campaign: makeCampaign(),
    });
  const rerenderTo = (
    view: ReturnType<typeof render>,
    owner: ReturnType<typeof makeBoundOwner>,
    id: string,
  ) =>
    view.rerender(
      <OwnerFenceContext.Provider value={owner.fence}>
        <QueryClientProvider client={owner.queryClient}>
          <PlayScene key={id} viewerId={viewerId} storyId={id} />
        </QueryClientProvider>
      </OwnerFenceContext.Provider>,
    );

  it('A to B drops A retry custody; a held A completion cannot touch B', async () => {
    const user = userEvent.setup();
    const hold = deferred<Response>();
    let putsN = 0;
    const { view, owner, calls } = mountActualPlay((call, tag) => {
      if (call.method === 'PUT') {
        putsN += 1;
        return hold.promise;
      }
      if (call.url === storyUrl) return markedResponse(tag, { body: campaignScene(5) });
      if (call.url === urlB) return markedResponse(tag, { body: sceneB() });
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('button', { name: /Look around/ });
    await user.click(screen.getByRole('button', { name: /Look around/ }));
    await user.click(screen.getByRole('button', { name: /Approach the gate/ }));
    await waitFor(() => expect(putsN).toBe(1));

    rerenderTo(view, owner, storyB);
    await screen.findByRole('heading', { name: 'Story B scene' });
    expect(screen.queryByRole('button', { name: 'Retry the same request' })).toBeNull();

    // Old A completion (non-ok) arrives late: no feedback or retry appears in B.
    hold.resolve(markedResponse(owner.capture.ref.tag, { status: 429, body: {} }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(screen.queryByRole('button', { name: 'Retry the same request' })).toBeNull();
    expect(screen.queryByText(/Could not confirm/)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Story B scene' })).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
  });
});

describe('actual PlayScene mode admission (real hooks and content)', () => {
  const setHash = async (hash: string) => {
    await act(async () => {
      window.location.hash = hash;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
  };
  afterEach(() => {
    window.location.hash = '';
  });

  it('a stale Now handler captured before Now to Journal to Now is refused; a fresh one sends', async () => {
    const { calls } = mountActualPlay((call, tag) => {
      if (call.method === 'PUT') return markedResponse(tag, { status: 429, body: {} });
      if (call.url === storyUrl) return markedResponse(tag, { body: campaignScene(5) });
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('heading', { name: 'Ashfall Approach' });
    const stale = campaignProbe.command!;
    const body = { expectedRevision: 3, offerId: 'x', path: ['look'] };

    await setHash('#story-journal');
    // Hidden Now: even the current handler is denied.
    act(() => campaignProbe.command!.send('actions', body));
    await setHash('#story-frame-now');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([]);

    // The pre-away closure carries the old generation and is refused.
    act(() => stale.send('actions', body));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([]);

    // Control: the handler from the current render is admitted.
    act(() => campaignProbe.command!.send('actions', body));
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1),
    );
  });
});

describe('actual PlayScene frozen settings and selected passage across root 404 (real hooks and content)', () => {
  const passageP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const HASH = 'c'.repeat(64);
  const historyItem = {
    id: passageP,
    sequence: 5,
    content: { version: 1, title: 'First saved', paragraphs: ['First saved prose.'] },
  };
  const sceneBody = () => ({
    id: fixtureIds.storyId,
    revision: 9,
    viewVersion: 2,
    canRespond: false,
    items: [],
    decision: null,
    waiting: null,
    lineage: null,
    current: {
      id: passageP,
      content: { version: 1, title: 'Scene', paragraphs: ['Scene.'] },
      interaction: null,
    },
    resolution: null,
    asOfSequence: 5,
    checkpointHash: HASH,
    canon: { rootHash: null, rootRevision: 0 },
  });
  afterEach(() => {
    window.location.hash = '';
  });

  it('keeps the frozen settings request and selected passage through root 404 and Check; history and checkpoint Checks are independent', async () => {
    const user = userEvent.setup();
    const flags = { root: 'ok', history: 'ok', scene: 'ok' } as Record<string, string>;
    const puts: string[] = [];
    const { owner, calls } = mountActualPlay((call, tag) => {
      if (call.method === 'PUT') {
        puts.push(call.url);
        return markedResponse(tag, { status: 429, body: {} });
      }
      if (call.url === storyUrl) {
        return flags.root === 'gone'
          ? markedResponse(tag, { status: 404, body: {} })
          : markedResponse(tag, { body: campaignScene(5) });
      }
      if (call.url.endsWith('/history') || call.url.includes('/history?')) {
        return flags.history === 'gone'
          ? markedResponse(tag, { status: 404, body: { code: 'not_found' } })
          : markedResponse(tag, { body: { items: [historyItem], nextBefore: null } });
      }
      if (/\/scenes\/5$/.test(call.url)) {
        return flags.scene === 'gone'
          ? markedResponse(tag, { status: 404, body: { code: 'not_found' } })
          : markedResponse(tag, { body: sceneBody() });
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('heading', { name: 'Ashfall Approach' });

    // Freeze a settings request (429 leaves it retry-eligible).
    await user.click(screen.getByText('Save these settings for the next action'));
    await screen.findByRole('button', { name: 'Retry settings save' });
    expect(puts).toHaveLength(1);

    // Open the Journal and select a historical passage.
    await act(async () => {
      window.location.hash = '#story-journal';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await user.click(await screen.findByRole('button', { name: 'Read saved passages' }));
    await user.click(await screen.findByRole('button', { name: /5\. First saved/ }));
    await screen.findByText('First saved prose.');

    // Root 404: everything private disappears; custody stays mounted above.
    flags.root = 'gone';
    await act(async () => {
      await owner.queryClient.refetchQueries({
        queryKey: queryKeys.storySnapshot(viewerId, fixtureIds.storyId),
      });
    });
    await screen.findByRole('button', { name: 'Check' });
    expect(screen.queryByText('First saved prose.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry settings save' })).toBeNull();
    const refusedCalls = calls.length;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(calls.length).toBe(refusedCalls);

    // Exact root Check commits; frozen request and selection come back.
    flags.root = 'ok';
    await user.click(screen.getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Check' })).toBeNull());
    expect(
      await screen.findByRole('button', { name: 'Retry settings save', hidden: true }),
    ).toBeInTheDocument();
    // Inherited history barrier needs its own Check; the selection is retained.
    const checkHistory = await screen.findByRole('button', { name: 'Check saved chronology' });
    expect(screen.queryByText('First saved prose.')).toBeNull();
    await user.click(checkHistory);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Check saved chronology' })).toBeNull(),
    );
    // The checkpoint barrier is independent: Check it only if still latched.
    const checkScene = screen.queryByRole('button', { name: 'Check saved scene' });
    if (checkScene) await user.click(checkScene);
    expect(await screen.findByText('First saved prose.')).toBeInTheDocument();

    // Same-ID retry after the Check, from current Now: same URL, one more PUT.
    await act(async () => {
      window.location.hash = '#story-frame-now';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await user.click(screen.getByRole('button', { name: 'Retry settings save' }));
    await waitFor(() => expect(puts).toHaveLength(2));
    expect(puts[1]).toBe(puts[0]);
  });

  function mountJournal(flags: Record<string, string>, puts: string[], presetPuts: unknown[]) {
    return mountActualPlay((call, tag) => {
      if (call.method === 'PUT') {
        if (call.url.includes('/stories/presets/')) {
          presetPuts.push(call.url);
        } else {
          puts.push(call.url);
        }
        return markedResponse(tag, { status: 429, body: {} });
      }
      if (call.url === storyUrl) {
        return flags.root === 'gone'
          ? markedResponse(tag, { status: 404, body: {} })
          : markedResponse(tag, { body: campaignScene(5) });
      }
      if (call.url.endsWith('/history') || call.url.includes('/history?')) {
        return markedResponse(tag, { body: { items: [historyItem], nextBefore: null } });
      }
      if (/\/scenes\/5$/.test(call.url)) {
        return flags.scene === 'gone'
          ? markedResponse(tag, { status: 404, body: { code: 'not_found' } })
          : markedResponse(tag, { body: sceneBody() });
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
  }
  const goto = (hash: string) =>
    act(async () => {
      window.location.hash = hash;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

  it('history Check restores only chronology; checkpoint Check restores only the checkpoint projection; selection survives mode away/back', async () => {
    const user = userEvent.setup();
    const flags = { root: 'ok', scene: 'gone' } as Record<string, string>;
    const { owner } = mountJournal(flags, [], []);
    await screen.findByRole('heading', { name: 'Ashfall Approach' });
    await goto('#story-journal');
    await user.click(await screen.findByRole('button', { name: 'Read saved passages' }));
    await user.click(await screen.findByRole('button', { name: /5\. First saved/ }));
    // Checkpoint 404: authorized selected prose stays, checkpoint projection and fork are hidden.
    expect(await screen.findByRole('button', { name: 'Check saved scene' })).toBeInTheDocument();
    expect(screen.getByText('First saved prose.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fork from this scene' })).toBeNull();

    // Selection survives Journal -> Now -> Journal.
    await goto('#story-frame-now');
    await goto('#story-journal');
    expect(await screen.findByText('First saved prose.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check saved scene' })).toBeInTheDocument();

    // Root 404 then root Check: chronology needs its own Check; checkpoint stays closed.
    flags.root = 'gone';
    await act(async () => {
      await owner.queryClient.refetchQueries({
        queryKey: queryKeys.storySnapshot(viewerId, fixtureIds.storyId),
      });
    });
    await screen.findByRole('button', { name: 'Check' });
    flags.root = 'ok';
    await user.click(screen.getByRole('button', { name: 'Check' }));
    const checkHistory = await screen.findByRole('button', { name: 'Check saved chronology' });
    await user.click(checkHistory);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Check saved chronology' })).toBeNull(),
    );
    // History Check restored only chronology: the checkpoint is still refused.
    expect(await screen.findByRole('button', { name: 'Check saved scene' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fork from this scene' })).toBeNull();

    // Checkpoint Check restores only the checkpoint projection.
    flags.scene = 'ok';
    await user.click(screen.getByRole('button', { name: 'Check saved scene' }));
    expect(await screen.findByRole('button', { name: 'Fork from this scene' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check saved scene' })).toBeNull();
  });

  it('a frozen preset save keeps its exact request through root 404 and Check; retry reuses the same ID', async () => {
    const user = userEvent.setup();
    const flags = { root: 'ok', scene: 'ok' } as Record<string, string>;
    const presetPuts: unknown[] = [];
    const { owner, calls } = mountJournal(flags, [], presetPuts);
    await screen.findByRole('heading', { name: 'Ashfall Approach' });
    await user.type(screen.getByLabelText(/Private preset name/i), 'My preset');
    await user.click(screen.getByRole('button', { name: 'Save as a private preset' }));
    await waitFor(() => expect(presetPuts).toHaveLength(1));
    const first = calls.find((c) => c.method === 'PUT' && c.url.includes('/stories/presets/'))!;
    const retryName = /Retry preset save/i;
    await screen.findByRole('button', { name: retryName });

    flags.root = 'gone';
    await act(async () => {
      await owner.queryClient.refetchQueries({
        queryKey: queryKeys.storySnapshot(viewerId, fixtureIds.storyId),
      });
    });
    await screen.findByRole('button', { name: 'Check' });
    expect(screen.queryByRole('button', { name: retryName })).toBeNull();
    flags.root = 'ok';
    await user.click(screen.getByRole('button', { name: 'Check' }));
    await user.click(await screen.findByRole('button', { name: retryName }));
    await waitFor(() => expect(presetPuts).toHaveLength(2));
    expect(presetPuts[1]).toBe(first.url);
  });
});

describe('actual PlayScene new-passage cue (real parent, real frame)', () => {
  afterEach(() => {
    window.location.hash = '';
  });
  it('shows one cue for the latest passage only, and none on first mount', async () => {
    const user = userEvent.setup();
    let passage = 0;
    const scenes = [
      campaignScene(5),
      ...[6, 7].map((v) => {
        const base = campaignScene(v, `Passage ${v}`);
        return {
          ...base,
          current: { ...base.current, id: `0000000${v}-0000-4000-8000-000000000000` },
        };
      }),
    ];
    const { owner } = mountActualPlay((call, tag) => {
      if (call.url === storyUrl) {
        return markedResponse(tag, { body: scenes[passage] });
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('heading', { name: 'Ashfall Approach' });
    expect(screen.queryByText(/Read new passage/i)).toBeNull();
    for (const next of [1, 2]) {
      passage = next;
      await act(async () => {
        await owner.queryClient.refetchQueries({
          queryKey: queryKeys.storySnapshot(viewerId, fixtureIds.storyId),
        });
      });
    }
    await screen.findByRole('heading', { name: 'Passage 7' });
    expect(screen.getAllByText(/Read new passage/i)).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: 'Passage 6' })).toBeNull();
    await user.click(screen.getByText(/Read new passage/i));
  });
});

describe('actual PlayScene request identities and bodies (PX-E1-R02 T02)', () => {
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  afterEach(() => {
    window.location.hash = '';
    sessionStorage.clear();
  });

  it('a settings PUT carries the exact path, one operation id and exact body; the frozen retry reuses both', async () => {
    const user = userEvent.setup();
    const { calls, bodyOf } = mountActualPlay((call, tag) => {
      if (call.method === 'PUT') return markedResponse(tag, { status: 429, body: {} });
      if (call.url === storyUrl) return markedResponse(tag, { body: campaignScene(5) });
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('heading', { name: 'Ashfall Approach' });
    const putsOf = (re: RegExp) =>
      calls.filter((c) => c.method === 'PUT' && re.test(c.url));

    await user.click(screen.getByText('Save these settings for the next action'));
    await screen.findByRole('button', { name: 'Retry settings save' });
    const settingsRe = new RegExp(`^/api/web/v1/stories/${fixtureIds.storyId}/settings/${uuid}$`);
    expect(putsOf(settingsRe)).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Retry settings save' }));
    await waitFor(() => expect(putsOf(settingsRe)).toHaveLength(2));
    const [s1, s2] = putsOf(settingsRe);
    expect(s2!.url).toBe(s1!.url);
    expect(bodyOf(s1!)).toBeDefined();
    expect(bodyOf(s2!)).toEqual(bodyOf(s1!));
    expect(bodyOf(s1!)).toEqual({
      expectedRevision: 1,
      creative: {
        profile: { id: 'chronicler', revision: 1 },
        tone: 'Measured.',
        emphasis: 'balanced',
        surprises: 'occasional',
        tags: [],
        guidance: [],
      },
    });
  });

  it('a preset PUT carries one operation id and an exact body; the frozen retry reuses both', async () => {
    const user = userEvent.setup();
    const { calls, bodyOf } = mountActualPlay((call, tag) => {
      if (call.method === 'PUT') return markedResponse(tag, { status: 429, body: {} });
      if (call.url === storyUrl) return markedResponse(tag, { body: campaignScene(5) });
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('heading', { name: 'Ashfall Approach' });
    const putsOf = (re: RegExp) =>
      calls.filter((c) => c.method === 'PUT' && re.test(c.url));

    const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
    await user.type(screen.getByLabelText(/Private preset name/i), 'My preset');
    await user.click(screen.getByRole('button', { name: 'Save as a private preset' }));
    const presetRe = new RegExp(`^/api/web/v1/stories/presets/${uuid}$`);
    await waitFor(() => expect(putsOf(presetRe)).toHaveLength(1));
    await user.click(await screen.findByRole('button', { name: /Retry preset save/i }));
    await waitFor(() => expect(putsOf(presetRe)).toHaveLength(2));
    const [p1, p2] = putsOf(presetRe);
    expect(p2!.url).toBe(p1!.url);
    expect(bodyOf(p1!)).toBeDefined();
    expect(bodyOf(p2!)).toEqual(bodyOf(p1!));
    expect(bodyOf(p1!)).toEqual({
      name: 'My storytellerMy preset',
      creative: {
        profile: { id: 'chronicler', revision: 1 },
        tone: 'Measured.',
        emphasis: 'balanced',
        surprises: 'occasional',
        tags: [],
        guidance: [],
      },
    });
    expect(putsOf(/\/settings\//)).toEqual([]);
  });
});

describe('actual PlayScene A to B late effects, SSE and neutral-refusal custody (PX-E1-R02 T02)', () => {
  const storyB = '99999999-9999-4999-8999-999999999999';
  const urlB = `/api/web/v1/stories/${storyB}`;
  const keysOf = () => Object.keys(sessionStorage).sort();
  afterEach(() => {
    window.location.hash = '';
    sessionStorage.clear();
  });

  it('a delayed A success released after A to B leaves B content, cache, storage and navigation untouched', async () => {
    const user = userEvent.setup();
    const hold = deferred<Response>();
    const sceneB = makeStorySnapshot({
      id: storyB,
      viewVersion: 5,
      title: 'Story B scene',
      campaign: makeCampaign(),
    });
    const { view, owner, calls } = mountActualPlay((call, tag) => {
      if (call.method === 'PUT') return hold.promise;
      if (call.url === storyUrl) return markedResponse(tag, { body: campaignScene(5) });
      if (call.url === urlB) return markedResponse(tag, { body: sceneB });
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('button', { name: /Look around/ });
    await user.click(screen.getByRole('button', { name: /Look around/ }));
    await user.click(screen.getByRole('button', { name: /Approach the gate/ }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1));

    view.rerender(
      <OwnerFenceContext.Provider value={owner.fence}>
        <QueryClientProvider client={owner.queryClient}>
          <PlayScene key={storyB} viewerId={viewerId} storyId={storyB} />
        </QueryClientProvider>
      </OwnerFenceContext.Provider>,
    );
    await screen.findByRole('heading', { name: 'Story B scene' });
    const keyB = queryKeys.storySnapshot(viewerId, storyB);
    const cachedB = owner.queryClient.getQueryData(keyB);
    const storageBefore = keysOf();
    const navBefore = [...navProbe.calls];
    const callsBefore = calls.length;

    // The delayed A completion is a SUCCESS carrying a newer A snapshot.
    hold.resolve(
      markedResponse(owner.capture.ref.tag, {
        body: campaignScene(30, 'A late success'),
      }),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(screen.queryByText('A late success')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry the same request' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Story B scene' })).toBeInTheDocument();
    expect(owner.queryClient.getQueryData(keyB)).toBe(cachedB);
    expect(
      (owner.queryClient.getQueryData(keyB) as { id: string }).id,
    ).toBe(storyB);
    expect(keysOf()).toEqual(storageBefore);
    expect(navProbe.calls).toEqual(navBefore);
    expect(calls.slice(callsBefore).filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('an SSE hint after root refusal cannot restore authority; only an explicit Check commits', async () => {
    const user = userEvent.setup();
    let root: 'ok' | 'gone' | 'fresh' = 'ok';
    const { owner, calls } = mountActualPlay((call, tag) => {
      if (call.url === storyUrl) {
        if (root === 'gone') return markedResponse(tag, { status: 404, body: {} });
        if (root === 'fresh')
          return markedResponse(tag, { body: campaignScene(40, 'Explicit Check scene') });
        return markedResponse(tag, { body: campaignScene(5) });
      }
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('heading', { name: 'Ashfall Approach' });
    const source = requireSource();
    await act(async () => {
      source.emitOpen();
    });

    root = 'gone';
    await act(async () => {
      await owner.queryClient.refetchQueries({
        queryKey: queryKeys.storySnapshot(viewerId, fixtureIds.storyId),
      });
    });
    await screen.findByRole('button', { name: 'Check' });

    // The server now serves a valid newer view; an SSE hint must not surface it.
    root = 'fresh';
    const before = calls.length;
    await act(async () => {
      source.emitStoryUpdate(hintFor(40));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(screen.queryByRole('heading', { name: 'Explicit Check scene' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Ashfall Approach' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Check' })).toBeInTheDocument();
    expect(calls.slice(before).filter((c) => c.method !== 'GET')).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Check' }));
    await screen.findByRole('heading', { name: 'Explicit Check scene' });
    expect(screen.queryByRole('button', { name: 'Check' })).toBeNull();
  });

  it('a frozen resolution request survives neutral root refusal without private DOM; retry is the same operation after Check', async () => {
    const user = userEvent.setup();
    let root: 'ok' | 'gone' = 'ok';
    const { owner, calls } = mountActualPlay((call, tag) => {
      if (call.method === 'PUT') return markedResponse(tag, { status: 429, body: {} });
      if (call.url === storyUrl) {
        return root === 'gone'
          ? markedResponse(tag, { status: 404, body: {} })
          : markedResponse(tag, { body: makeStorySnapshot({ viewVersion: 5 }) });
      }
      if (call.url.endsWith('/receipt')) return markedResponse(tag, { status: 404, body: {} });
      throw new Error(`unexpected request ${call.method} ${call.url}`);
    });
    await screen.findByRole('heading', { name: 'Ashfall Approach' });
    const putUrls = () => calls.filter((c) => c.method === 'PUT').map((c) => c.url);

    await user.click(screen.getByRole('button', { name: 'Walk the gate road' }));
    await screen.findByRole('button', { name: 'Retry the same choice' });
    const frozen = putUrls();
    expect(frozen).toHaveLength(1);
    expect(frozen[0]).toMatch(/\/resolutions\/[0-9a-f-]{36}$/);
    const pointers = keysOf();
    expect(pointers).toHaveLength(1);

    root = 'gone';
    await act(async () => {
      await owner.queryClient.refetchQueries({
        queryKey: queryKeys.storySnapshot(viewerId, fixtureIds.storyId),
      });
    });
    await screen.findByRole('button', { name: 'Check' });
    expect(screen.queryByRole('button', { name: 'Retry the same choice' })).toBeNull();
    expect(keysOf()).toEqual(pointers);
    expect(screen.queryByText('Walk the gate road')).toBeNull();
    expect(screen.queryByText('Journal')).toBeNull();
    const settled = calls.length;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(calls.length).toBe(settled);

    root = 'ok';
    await user.click(screen.getByRole('button', { name: 'Check' }));
    await screen.findByRole('button', { name: 'Retry the same choice' });
    await user.click(screen.getByRole('button', { name: 'Retry the same choice' }));
    await waitFor(() => expect(putUrls()).toHaveLength(2));
    expect(putUrls()[1]).toBe(frozen[0]);
  });
});
