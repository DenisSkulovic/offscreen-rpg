import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createBrowserQueryClient } from '@/src/shared/api/query-client';
import { queryKeys } from '@/src/shared/api/query-keys';
import { allocateStorySnapshotEpoch } from '@/src/shared/api/story-snapshot-write';
import { assertClientCapture, useWebOwner, type OwnerFence } from '@/src/shared/api/web-owner';
import { makeStorySnapshot } from '@/src/test/story-fixtures';
import {
  deferred,
  makeFetchStub,
  markedResponse,
  playerTag,
} from '@/src/test/web-owner-fixture';
import {
  AuthenticatedQueryProvider,
  LOGOUT_CHANNEL,
  clearAuthenticatedQueryCaches,
} from './authenticated-query-provider';
import {
  OwnerPageBoundary,
  RENEWAL_COOLDOWN_MS,
  useOwnerRenewalRegistration,
} from './owner-page-boundary';

/** In-memory BroadcastChannel: delivers to OTHER instances with the same name, like the real one. */
function installFakeBroadcastChannel() {
  const open = new Map<string, Set<FakeChannel>>();
  class FakeChannel {
    onmessage: ((event: MessageEvent) => void) | null = null;
    constructor(public readonly name: string) {
      if (!open.has(name)) open.set(name, new Set());
      open.get(name)!.add(this);
    }
    postMessage(data: unknown) {
      for (const peer of [...(open.get(this.name) ?? [])]) {
        if (peer !== this) peer.onmessage?.({ data } as MessageEvent);
      }
    }
    close() {
      open.get(this.name)?.delete(this);
      this.onmessage = null;
    }
  }
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  return { open };
}

type Captured = { fence: OwnerFence; client: QueryClient };
function Probe({ onCapture }: { onCapture: (c: Captured) => void }) {
  const { fence } = useWebOwner();
  const client = useQueryClient();
  useEffect(() => onCapture({ fence, client }), [fence, client, onCapture]);
  return <p>private content</p>;
}

function Registered({ redirect = false, children }: { redirect?: boolean; children?: ReactNode }) {
  useOwnerRenewalRegistration(redirect);
  return <>{children}</>;
}

let replace: ReturnType<typeof vi.fn>;
beforeEach(() => {
  replace = vi.fn();
  vi.spyOn(window.location, 'replace').mockImplementation(replace as never);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('AuthenticatedQueryProvider cross-tab logout', () => {
  it('clears a sibling tab Query cache on logout broadcast and hides private content (negative isolation)', async () => {
    installFakeBroadcastChannel();
    const tag = playerTag('a');
    const f = makeFetchStub(() => markedResponse(null, { status: 503 }));
    vi.stubGlobal('fetch', f.stub);
    let captured: Captured | null = null;
    const story = makeStorySnapshot();
    const key = queryKeys.storySnapshot('viewer-1', story.id);
    render(
      <AuthenticatedQueryProvider viewerId="viewer-1" ownerTag={tag}>
        <Probe
          onCapture={(c) => {
            captured = c;
            c.client.setQueryData(key, story);
          }}
        />
      </AuthenticatedQueryProvider>,
    );
    await waitFor(() => expect(captured).not.toBeNull());
    expect(captured!.client.getQueryData(key)).toBeDefined();

    act(() => clearAuthenticatedQueryCaches(createBrowserQueryClient()));

    await waitFor(() => expect(captured!.client.getQueryData(key)).toBeUndefined());
    // Sibling observed with the expected tag, got a marked 503: neutral unavailable, NOT signed out.
    await screen.findByText(/temporarily unavailable/i);
    expect(screen.queryByText('private content')).toBeNull();
    expect(replace).not.toHaveBeenCalled();
    expect(captured!.fence.getState()).toBe('suspended');
    expect(LOGOUT_CHANNEL).toBe('offscreen-auth');
  });
});

describe('keyed owner shell', () => {
  it('same viewer relogin under a different owner gets a new fence/client; old capture is dead everywhere', async () => {
    const f = makeFetchStub(() => markedResponse(null));
    vi.stubGlobal('fetch', f.stub);
    const seen: Captured[] = [];
    const onCapture = (c: Captured) => void seen.push(c);
    const ui = (tag: string) => (
      <AuthenticatedQueryProvider viewerId="viewer-1" ownerTag={tag}>
        <Probe onCapture={onCapture} />
      </AuthenticatedQueryProvider>
    );
    const { rerender } = render(ui(playerTag('a')));
    await waitFor(() => expect(seen).toHaveLength(1));
    const a = seen[0]!;
    const oldCapture = a.fence.capture();
    a.client.setQueryData(['x'], 'private-a');

    rerender(ui(playerTag('b')));
    await waitFor(() => expect(seen).toHaveLength(2));
    const b = seen[1]!;
    expect(b.fence).not.toBe(a.fence);
    expect(b.client).not.toBe(a.client);
    await waitFor(() => expect(a.fence.getState()).toBe('retired'));
    expect(a.client.getQueryData(['x'])).toBeUndefined();
    expect(b.client.getQueryData(['x'])).toBeUndefined();
    expect(() => assertClientCapture(b.client, oldCapture)).toThrow();
    expect(() => allocateStorySnapshotEpoch(b.client, oldCapture)).toThrow();
    expect(() => allocateStorySnapshotEpoch(b.client, b.fence.capture())).not.toThrow();
  });

  it('StrictMode double effect does not retire, and sends exactly one renewal POST', async () => {
    const tag = playerTag('a');
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const f = makeFetchStub(() => markedResponse(tag));
    vi.stubGlobal('fetch', f.stub);
    let captured: Captured | null = null;
    render(
      <StrictMode>
        <AuthenticatedQueryProvider viewerId="viewer-1" ownerTag={tag}>
          <Registered>
            <Probe onCapture={(c) => void (captured = c)} />
          </Registered>
        </AuthenticatedQueryProvider>
      </StrictMode>,
    );
    await waitFor(() => expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(1));
    await screen.findByText('private content'); // resumed after renewal, no reload
    expect(captured!.fence.getState()).toBe('active');
    expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    expect(replace).not.toHaveBeenCalled();
    nowSpy.mockRestore();
  });

  it('temporary child remount and overlapping focus triggers do not start a second POST', async () => {
    const tag = playerTag('a');
    let clock = 5_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const gate = deferred<Response>();
    let posts = 0;
    const f = makeFetchStub((call) => {
      if (call.method !== 'POST') return markedResponse(tag);
      posts += 1;
      return posts === 1 ? gate.promise : markedResponse(tag); // a Response body is single-use
    });
    vi.stubGlobal('fetch', f.stub);
    let setShown!: (v: boolean) => void;
    function Toggle() {
      const [shown, set] = useState(true);
      setShown = set;
      return shown ? <Registered><Probe onCapture={() => {}} /></Registered> : null;
    }
    render(
      <AuthenticatedQueryProvider viewerId="viewer-1" ownerTag={tag}>
        <Toggle />
      </AuthenticatedQueryProvider>,
    );
    await waitFor(() => expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(1));
    // Fence is suspended during the flight; children are hidden, so the registration unmounts anyway.
    act(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('pageshow'));
      document.dispatchEvent(new Event('visibilitychange'));
      setShown(false);
    });
    act(() => setShown(true));
    expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    expect(f.calls.filter((c) => c.method === 'GET')).toHaveLength(0); // coalesced into the flight

    await act(async () => gate.resolve(markedResponse(tag)));
    await screen.findByText('private content');
    expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(1);

    // Inside the 60s cooldown a wake only observes (GET), never renews; unchanged tag: no navigation.
    clock += RENEWAL_COOLDOWN_MS - 1;
    const before = f.calls.length;
    await act(async () => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(f.calls.length).toBe(before + 1));
    expect(f.calls.at(-1)).toMatchObject({ method: 'GET', url: '/api/web/v1/me' });
    await screen.findByText('private content');

    // After the cooldown a wake renews again.
    clock += RENEWAL_COOLDOWN_MS + 1;
    await act(async () => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    await screen.findByText('private content');
    expect(replace).not.toHaveBeenCalled();
  });

  it('expired session (401) with redirect policy goes to sign-in; without it shows neutral denied and no redirect', async () => {
    const tag = playerTag('a');
    vi.stubGlobal('fetch', makeFetchStub(() => markedResponse(null, { status: 401 })).stub);
    const first = render(
      <AuthenticatedQueryProvider viewerId="viewer-1" ownerTag={tag}>
        <Registered redirect><Probe onCapture={() => {}} /></Registered>
      </AuthenticatedQueryProvider>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(String(replace.mock.calls[0]![0])).not.toContain(tag);
    first.unmount();

    replace.mockClear();
    vi.spyOn(Date, 'now').mockReturnValue(9_000_000);
    render(
      <AuthenticatedQueryProvider viewerId="viewer-2" ownerTag={playerTag('c')}>
        <Registered redirect={false}><Probe onCapture={() => {}} /></Registered>
      </AuthenticatedQueryProvider>,
    );
    await screen.findByText(/no longer available/i);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByText('private content')).toBeNull();
  });

  it('renewal 503 shows neutral unavailable and does not falsely sign out; Try again observes and resumes', async () => {
    const tag = playerTag('a');
    vi.spyOn(Date, 'now').mockReturnValue(3_000_000);
    let healthy = false;
    const f = makeFetchStub(() => (healthy ? markedResponse(tag) : markedResponse(null, { status: 503 })));
    vi.stubGlobal('fetch', f.stub);
    render(
      <AuthenticatedQueryProvider viewerId="viewer-1" ownerTag={tag}>
        <Registered><Probe onCapture={() => {}} /></Registered>
      </AuthenticatedQueryProvider>,
    );
    await screen.findByText(/temporarily unavailable/i);
    expect(replace).not.toHaveBeenCalled();
    expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    healthy = true;
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    await screen.findByText('private content');
    expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(1); // retry never renews
  });
});

describe('OwnerPageBoundary render admission', () => {
  it('mismatched page purpose/tag never mounts children, retires the owner and hard-navigates', async () => {
    const mounted = vi.fn();
    function Child() {
      useEffect(() => mounted(), []);
      return <p>page B private</p>;
    }
    let captured: Captured | null = null;
    render(
      <AuthenticatedQueryProvider viewerId="viewer-1" ownerTag={playerTag('a')}>
        <Probe onCapture={(c) => void (captured = c)} />
        <OwnerPageBoundary purpose="player" tag={playerTag('b')}>
          <Child />
        </OwnerPageBoundary>
      </AuthenticatedQueryProvider>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(mounted).not.toHaveBeenCalled();
    expect(screen.queryByText('page B private')).toBeNull();
    expect(captured!.fence.getState()).toBe('retired');
  });

  it('matching page tag renders children', async () => {
    render(
      <AuthenticatedQueryProvider viewerId="viewer-1" ownerTag={playerTag('a')}>
        <OwnerPageBoundary purpose="player" tag={playerTag('a')}>
          <p>page A private</p>
        </OwnerPageBoundary>
      </AuthenticatedQueryProvider>,
    );
    await screen.findByText('page A private');
    expect(replace).not.toHaveBeenCalled();
  });
});
