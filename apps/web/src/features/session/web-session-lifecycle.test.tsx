import { StrictMode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { OwnerFenceContext, useWebOwner, type OwnerFence } from '@/src/shared/api/web-owner';
import { isOwnerCookieUncertain } from '@/src/shared/api/web-transport';
import {
  deferred,
  flush,
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
  playerRef,
  playerTag,
  registerTestCoordinator,
  staffTag,
} from '@/src/test/web-owner-fixture';
import {
  OWNER_BASE_HINT_CHANNEL,
  OwnerShell,
  RENEWAL_COOLDOWN_MS,
} from './owner-page-boundary';
import { SessionRefresh } from './session-refresh';
import { SignOutButton } from './sign-out-button';

const SIGN_OUT = '/api/web/v1/session/sign-out';
const REFRESH = '/api/web/v1/session/refresh';
const NO_LOGOUT = { channel: 'lifecycle-test', type: 'logout', flush: () => undefined };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/* ----------------------------- sign-out (explicit) ---------------------------- */

function mountSignOut(respond: Parameters<typeof makeFetchStub>[0]) {
  const owner = makeBoundOwner(playerRef());
  const coordinator = registerTestCoordinator(owner.fence);
  const net = makeFetchStub(respond);
  vi.stubGlobal('fetch', net.stub);
  render(
    <OwnerFenceContext.Provider value={owner.fence}>
      <QueryClientProvider client={owner.queryClient}>
        <SignOutButton />
      </QueryClientProvider>
    </OwnerFenceContext.Provider>,
  );
  return { ...owner, ...coordinator, net };
}
const signOutButton = () => screen.getByRole('button', { name: /sign out|signing out/i });

describe('SignOutButton (explicit guarded sign-out)', () => {
  it.each([200, 204])('marked %i: one POST under double click, owner retired, navigates once to /', async (status) => {
    const { net, fence, navigations, ended } = mountSignOut(() =>
      markedResponse(playerTag(), { status, body: status === 200 ? {} : undefined }),
    );
    await userEvent.setup().dblClick(signOutButton());
    await waitFor(() => expect(navigations).toEqual(['/']));
    expect(net.calls).toEqual([{ url: SIGN_OUT, method: 'POST', ownerHeader: playerTag() }]);
    expect(fence.getState()).toBe('retired');
    expect(ended).toEqual([]); // success is not an owner-end: it is a navigation
  });

  it.each([
    ['401 denied', () => markedResponse(null, { status: 401 }), 'retired'],
    ['409 owner changed', () => markedResponse(null, { status: 409, body: { code: 'web_owner_changed' } }), 'retired'],
  ] as const)('%s: owner retired, never a false logout navigation', async (_name, respond, state) => {
    const { fence, navigations, net } = mountSignOut(respond);
    await userEvent.setup().click(signOutButton());
    await waitFor(() => expect(fence.getState()).toBe(state));
    expect(navigations).toEqual([]);
    expect(net.calls).toHaveLength(1);
  });

  it.each([
    ['marked 500', () => markedResponse(playerTag(), { status: 500 })],
    ['marked 503', () => markedResponse(playerTag(), { status: 503 })],
    ['unmarked 200', () => markedResponse(playerTag(), { marked: false })],
    ['200 without owner tag', () => markedResponse(null)],
  ])('%s: owner stays suspended, neutral alert, no navigation, no replay', async (_n, respond) => {
    const { fence, navigations, net } = mountSignOut(respond);
    const user = userEvent.setup();
    await user.click(signOutButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be completed/i);
    expect(fence.getState()).toBe('suspended');
    expect(isOwnerCookieUncertain(fence)).toBe(false);
    await user.click(signOutButton()); // suspended owner: no capture, no request
    await flush();
    expect(net.calls).toHaveLength(1);
    expect(navigations).toEqual([]);
  });

  it('timeout/network uncertainty: cookie-uncertain, suspended, no navigation, no replay', async () => {
    const { fence, navigations, net } = mountSignOut(() => {
      throw new TypeError('network');
    });
    const user = userEvent.setup();
    await user.click(signOutButton());
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(isOwnerCookieUncertain(fence)).toBe(true);
    await user.click(signOutButton());
    await flush();
    expect(net.calls).toHaveLength(1);
    expect(navigations).toEqual([]);
  });

  it('a delayed response keeps the button pending and the owner suspended until it settles', async () => {
    const gate = deferred<Response>();
    const { fence, navigations } = mountSignOut(() => gate.promise as unknown as Response);
    await userEvent.setup().click(signOutButton());
    expect(signOutButton()).toBeDisabled();
    expect(fence.getState()).toBe('suspended');
    expect(navigations).toEqual([]);
    gate.resolve(markedResponse(playerTag(), { status: 204 }));
    await waitFor(() => expect(navigations).toEqual(['/']));
  });
});

/* ------------------------ SessionRefresh via the keyed shell ------------------------ */

let now = 1_000_000;
let assign: ReturnType<typeof vi.fn>;
let replace: ReturnType<typeof vi.fn>;
beforeEach(() => {
  now = 1_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  assign = vi.fn();
  replace = vi.fn();
  vi.spyOn(window.location, 'assign').mockImplementation(assign as never);
  vi.spyOn(window.location, 'replace').mockImplementation(replace as never);
});

type Route = (url: string, method: string) => Response | Promise<Response>;
/** Same-tag renewal: refresh ok, then expected-tag bootstrap ok. */
const sameTag: Route = (url, method) => {
  if (url === REFRESH) return markedResponse(playerTag(), { body: {} });
  if (method === 'GET' && url === '/api/web/v1/me') return markedResponse(playerTag(), { body: {} });
  if (method === 'GET' && url === '/api/web/v1/admin/me') return markedResponse(staffTag(), { body: {} });
  return markedResponse(null, { status: 503 });
};

function mountShell(route: Route, opts: { redirect?: boolean; strict?: boolean } = {}) {
  const net = makeFetchStub((call) => route(call.url, call.method));
  vi.stubGlobal('fetch', net.stub);
  const seen: { fence: OwnerFence | null } = { fence: null };
  function Probe() {
    seen.fence = useWebOwner().fence;
    return <p>private</p>;
  }
  let setShown: (v: boolean) => void = () => undefined;
  function Page() {
    const [shown, set] = useState(true);
    setShown = set;
    return (
      <OwnerShell purpose="player" tag={playerTag()} logout={NO_LOGOUT}>
        <Probe />
        {shown ? <SessionRefresh redirectOnExpiry={opts.redirect ?? true} /> : null}
      </OwnerShell>
    );
  }
  const tree = opts.strict ? (
    <StrictMode>
      <Page />
    </StrictMode>
  ) : (
    <Page />
  );
  const view = render(tree);
  return { net, seen, view, toggle: (v: boolean) => act(() => setShown(v)) };
}
const posts = (net: { calls: { url: string; method: string }[] }) =>
  net.calls.filter((c) => c.method === 'POST');

describe('SessionRefresh (registration only)', () => {
  it('renders nothing and starts exactly one renewal under StrictMode; same tag resumes without reload', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const { net, seen } = mountShell(sameTag, { strict: true });
    await waitFor(() => expect(seen.fence?.getState()).toBe('active'));
    await waitFor(() => expect(net.calls.some((c) => c.url === '/api/web/v1/me')).toBe(true));
    await flush(30);
    expect(posts(net)).toEqual([{ url: REFRESH, method: 'POST', ownerHeader: playerTag() }]);
    await waitFor(() => expect(seen.fence?.getState()).toBe('active'));
    expect(screen.getByText('private')).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    // No periodic timer (ignore testing-library's own 50ms waitFor poll).
    expect(setIntervalSpy.mock.calls.filter(([, ms]) => ms !== 50)).toEqual([]);
  });

  it('same-tag remount of SessionRefresh owns no POST', async () => {
    const { net, toggle, seen } = mountShell(sameTag);
    await waitFor(() => expect(net.calls.some((c) => c.url === '/api/web/v1/me')).toBe(true));
    await waitFor(() => expect(seen.fence?.getState()).toBe('active'));
    await toggle(false);
    await toggle(true);
    now += RENEWAL_COOLDOWN_MS * 5;
    await flush(30);
    expect(posts(net)).toHaveLength(1);
  });

  it('focus inside the 60s cooldown observes only; after the cooldown it renews once', async () => {
    const { net, seen } = mountShell(sameTag);
    await waitFor(() => expect(net.calls.some((c) => c.url === '/api/web/v1/me')).toBe(true));
    await waitFor(() => expect(seen.fence?.getState()).toBe('active'));
    now += RENEWAL_COOLDOWN_MS - 1;
    fireEvent.focus(window);
    await waitFor(() => expect(net.calls.filter((c) => c.method === 'GET').length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(seen.fence?.getState()).toBe('active'));
    expect(posts(net)).toHaveLength(1);
    now += 2;
    fireEvent.focus(window);
    await waitFor(() => expect(posts(net)).toHaveLength(2));
    await waitFor(() => expect(seen.fence?.getState()).toBe('active'));
  });

  it('changed tag after renewal retires the owner and redirects once; redirectOnExpiry=false does not', async () => {
    const changed: Route = (url, method) =>
      url === REFRESH
        ? markedResponse(playerTag(), { body: {} })
        : method === 'GET'
          ? markedResponse(playerTag('d'), { body: {} })
          : markedResponse(null, { status: 503 });
    const first = mountShell(changed);
    await waitFor(() => expect(first.seen.fence?.getState()).toBe('retired'));
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(String(replace.mock.calls[0]![0])).toMatch(/sign-in/i);
    expect(assign).not.toHaveBeenCalled();
    first.view.unmount();
    replace.mockClear();
    const second = mountShell(changed, { redirect: false });
    await waitFor(() => expect(second.seen.fence?.getState()).toBe('retired'));
    await flush(20);
    expect(replace).not.toHaveBeenCalled();
  });

  it.each([
    ['marked 503', () => markedResponse(playerTag(), { status: 503 })],
    ['network failure', () => {
      throw new TypeError('network');
    }],
  ])('%s on renewal is neutral: no redirect/reload, owner not retired, no second POST', async (_n, respond) => {
    const { net, seen } = mountShell(() => respond());
    await waitFor(() => expect(seen.fence?.getState()).toBe('suspended'));
    await flush(30);
    expect(replace).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(posts(net)).toHaveLength(1);
  });

  it('a delayed renewal response cannot enable another owner flight or resume early', async () => {
    const gate = deferred<Response>();
    const { net, seen } = mountShell((url, ...rest) =>
      url === REFRESH ? (gate.promise as unknown as Response) : sameTag(url, ...rest),
    );
    await waitFor(() => expect(posts(net)).toHaveLength(1));
    expect(seen.fence?.getState()).toBe('suspended');
    now += RENEWAL_COOLDOWN_MS * 3;
    fireEvent.focus(window);
    await flush(20);
    expect(posts(net)).toHaveLength(1);
    expect(net.calls.filter((c) => c.method === 'GET')).toHaveLength(0);
    expect(seen.fence?.getState()).toBe('suspended');
    gate.resolve(markedResponse(playerTag(), { body: {} }));
    await waitFor(() => expect(seen.fence?.getState()).toBe('active'));
  });
});

/* ----------------------------- cross-tab base hints ---------------------------- */

describe('cross-tab base lifecycle hint', () => {
  it('a sibling sign-out start suspends the base owner (no renewal, no sign-out); settled only observes', async () => {
    const open = new Map<string, Set<{ onmessage: ((e: MessageEvent) => void) | null }>>();
    class FakeChannel {
      onmessage: ((e: MessageEvent) => void) | null = null;
      constructor(public readonly name: string) {
        if (!open.has(name)) open.set(name, new Set());
        open.get(name)!.add(this);
      }
      postMessage() {}
      close() {
        open.get(this.name)?.delete(this);
      }
    }
    vi.stubGlobal('BroadcastChannel', FakeChannel);
    const net = makeFetchStub((call) => sameTag(call.url, call.method));
    vi.stubGlobal('fetch', net.stub);
    let fence!: OwnerFence;
    function Probe() {
      fence = useWebOwner().fence;
      return <p>private</p>;
    }
    render(
      <OwnerShell purpose="player" tag={playerTag()} logout={NO_LOGOUT}>
        <Probe />
      </OwnerShell>,
    );
    const deliver = (phase: string) =>
      act(() => {
        for (const peer of open.get(OWNER_BASE_HINT_CHANNEL) ?? []) {
          peer.onmessage?.({ data: { kind: 'sign-out', phase } } as MessageEvent);
        }
      });
    await deliver('start');
    expect(fence.getState()).toBe('suspended');
    expect(net.calls).toHaveLength(0);
    await deliver('settled');
    await waitFor(() => expect(fence.getState()).toBe('active'));
    expect(net.calls.map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/web/v1/me']);
  });
});
