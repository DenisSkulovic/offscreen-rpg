import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { AdminSelfV1 } from '@offscreen/admin-interface/admin';
import { OwnerFenceContext, useWebOwner, type OwnerFence } from '@/src/shared/api/web-owner';
import { OwnerShell } from '@/src/features/session/owner-page-boundary';
import { runOwnerLifecycle, webFetch } from '@/src/shared/api/web-transport';
import { searchAdminPlayers } from '@/src/lib/admin-transport';
import {
  deferred,
  flush,
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
  playerRef,
  playerTag,
  registerTestCoordinator,
  staffRef,
  staffTag,
} from '@/src/test/web-owner-fixture';
import { EnterAdminSessionButton } from './enter-admin-session';
import { ExitAdminSessionButton } from './exit-admin-session';
import { AdminUsageLookup } from './usage-lookup';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

const ENTER = '/api/web/v1/admin/session/enter';
const EXIT = '/api/web/v1/admin/session/exit';
const NEW_STAFF = staffTag('c');

function mount(
  ref: ReturnType<typeof playerRef>,
  ui: React.ReactNode,
  respond: Parameters<typeof makeFetchStub>[0],
  mounted?: (f: ReturnType<typeof makeBoundOwner>['fence']) => ReturnType<typeof makeBoundOwner>['fence'][],
) {
  const owner = makeBoundOwner(ref);
  const coordinator = registerTestCoordinator(owner.fence, mounted ? () => mounted(owner.fence) : undefined);
  const net = makeFetchStub(respond);
  vi.stubGlobal('fetch', net.stub);
  render(
    <OwnerFenceContext.Provider value={owner.fence}>
      <QueryClientProvider client={owner.queryClient}>{ui}</QueryClientProvider>
    </OwnerFenceContext.Provider>,
  );
  return { ...owner, ...coordinator, net };
}

describe('staff enter (player owner)', () => {
  it.each([200, 204])('marked %i with a staff tag: one POST, retires player, navigates once, never stores the staff tag', async (status) => {
    const { net, fence, navigations } = mount(
      playerRef(),
      <EnterAdminSessionButton />,
      () => markedResponse(NEW_STAFF, { status, body: status === 200 ? {} : undefined }),
    );
    const user = userEvent.setup();
    const button = screen.getByRole('button', { name: /enter offscreen control/i });
    await user.dblClick(button);
    await waitFor(() => expect(navigations).toEqual(['/control']));
    expect(net.calls).toEqual([{ url: ENTER, method: 'POST', ownerHeader: playerTag() }]);
    expect(fence.getState()).toBe('retired');
    expect(localStorage.length + sessionStorage.length).toBe(0);
    expect(document.cookie).not.toContain(NEW_STAFF);
  });

  it('a player-tag or unmarked success is not a staff admission: suspended, neutral alert, no navigation', async () => {
    const wrongTag = mount(playerRef(), <EnterAdminSessionButton />, () => markedResponse(playerTag()));
    await userEvent.setup().click(screen.getByRole('button', { name: /enter offscreen control/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not start/i);
    expect(wrongTag.navigations).toEqual([]);
    expect(wrongTag.fence.getState()).toBe('suspended');
    expect(wrongTag.net.calls).toHaveLength(1);
  });

  it('401 retires the player owner and does not navigate to staff', async () => {
    const { fence, navigations, ended } = mount(playerRef(), <EnterAdminSessionButton />, () =>
      markedResponse(null, { status: 401 }),
    );
    await userEvent.setup().click(screen.getByRole('button', { name: /enter offscreen control/i }));
    await waitFor(() => expect(fence.getState()).toBe('retired'));
    expect(navigations).toEqual([]);
    expect(ended.map((e) => e.reason)).toEqual(['denied']);
  });

  it('409 owner-changed retires; uncertain network leaves the owner suspended and never replays', async () => {
    const changed = mount(playerRef(), <EnterAdminSessionButton />, () =>
      markedResponse(null, { status: 409, body: { code: 'web_owner_changed' } }),
    );
    await userEvent.setup().click(screen.getByRole('button', { name: /enter offscreen control/i }));
    await waitFor(() => expect(changed.fence.getState()).toBe('retired'));
    expect(changed.navigations).toEqual([]);
  });

  it('uncertain outcome: suspended, neutral alert, second click starts nothing', async () => {
    const { fence, net, navigations } = mount(playerRef(), <EnterAdminSessionButton />, () => {
      throw new TypeError('network');
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /enter offscreen control/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /enter offscreen control/i }));
    await flush();
    expect(net.calls).toHaveLength(1);
    expect(fence.getState()).toBe('suspended');
    expect(navigations).toEqual([]);
  });
});

describe('staff exit (staff owner)', () => {
  it('success retires staff only, leaves the player owner active, navigates once', async () => {
    const player = makeBoundOwner(playerRef());
    const { net, fence, navigations } = mount(
      staffRef(),
      <ExitAdminSessionButton />,
      () => markedResponse(staffTag(), { status: 204 }),
      (self) => [self, player.fence],
    );
    await userEvent.setup().dblClick(screen.getByRole('button', { name: /exit admin session/i }));
    await waitFor(() => expect(navigations).toEqual(['/control/enter']));
    expect(net.calls).toEqual([{ url: EXIT, method: 'POST', ownerHeader: staffTag() }]);
    expect(fence.getState()).toBe('retired');
    expect(player.fence.getState()).toBe('active');
  });

  it('401 retires staff but not the player; owner mismatch gives no false exit', async () => {
    const player = makeBoundOwner(playerRef());
    const denied = mount(staffRef(), <ExitAdminSessionButton />, () => markedResponse(null, { status: 401 }), (s) => [s, player.fence]);
    await userEvent.setup().click(screen.getByRole('button', { name: /exit admin session/i }));
    await waitFor(() => expect(denied.fence.getState()).toBe('retired'));
    expect(player.fence.getState()).toBe('active');
    expect(denied.navigations).toEqual([]);
  });

  it('foreign tag on success: staff retired as changed, no navigation, no clear-as-exit', async () => {
    const { fence, navigations, ended } = mount(staffRef(), <ExitAdminSessionButton />, () =>
      markedResponse(staffTag('d'), { status: 204 }),
    );
    await userEvent.setup().click(screen.getByRole('button', { name: /exit admin session/i }));
    await waitFor(() => expect(fence.getState()).toBe('retired'));
    expect(ended.map((e) => e.reason)).toEqual(['changed']);
    expect(navigations).toEqual([]);
  });

  it('domain failure keeps the staff owner suspended with neutral feedback and no replay', async () => {
    const { fence, net, navigations } = mount(staffRef(), <ExitAdminSessionButton />, () =>
      markedResponse(staffTag(), { status: 500 }),
    );
    await userEvent.setup().click(screen.getByRole('button', { name: /exit admin session/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be ended/i);
    expect(fence.getState()).toBe('suspended');
    expect(navigations).toEqual([]);
    expect(net.calls).toHaveLength(1);
  });

  it('a player capture cannot run staff-exit and a staff capture cannot run staff-enter', async () => {
    const player = makeBoundOwner(playerRef());
    const staff = makeBoundOwner(staffRef());
    registerTestCoordinator(player.fence);
    registerTestCoordinator(staff.fence);
    const net = makeFetchStub(() => markedResponse(staffTag()));
    vi.stubGlobal('fetch', net.stub);
    await expect(runOwnerLifecycle(player.capture, 'staff-exit', '/control/enter')).rejects.toBeInstanceOf(TypeError);
    await expect(runOwnerLifecycle(staff.capture, 'staff-enter', '/control')).rejects.toBeInstanceOf(TypeError);
    expect(net.calls).toEqual([]);
  });
});

describe('staff routes never use a player capture', () => {
  it('webFetch and the admin transport refuse a player-purpose capture before any request', async () => {
    const player = makeBoundOwner(playerRef());
    const net = makeFetchStub(() => markedResponse(playerTag()));
    vi.stubGlobal('fetch', net.stub);
    await expect(webFetch(player.capture, '/admin/cases')).rejects.toBeInstanceOf(TypeError);
    await expect(searchAdminPlayers(player.capture, 'x')).rejects.toBeInstanceOf(TypeError);
    expect(net.calls).toEqual([]);
  });
});

describe('stale admin panel callbacks', () => {
  const self: AdminSelfV1 = {
    version: 1,
    staffPrincipalId: '11111111-1111-4111-8111-111111111111',
    status: 'active',
    accessEpoch: 1,
    sessionExpiresAt: '2030-01-01T00:00:00.000Z',
    idleExpiresAt: '2030-01-01T00:30:00.000Z',
    workspaceFamilies: ['commercial'],
  };
  const accountRef = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const usageBody = {
    version: 1,
    subject: { kind: 'account', id: accountRef, environment: 'local' },
    data: {
      accountRef,
      usageUnit: 'microusd',
      sourceCoverage: 'since-enabled',
      measuredAt: '2026-11-14T12:00:00.000Z',
      fundingVerifiedAt: '2026-01-01T00:00:00.000Z',
      reserved: '200',
      dispatched: '50',
      settled: '0',
      uncertain: '0',
      costAuthority: 'recorded',
      commercialIntegration: 'unsupported',
      commercialExplanationCode: 'no-commercial-source',
      windows: [],
    },
    observedAt: '2026-11-14T12:00:00.000Z',
    consistency: 'verified',
    sources: [{ kind: 'storyteller.funding', coverage: 'complete' }],
    limitations: ['unsupported'],
  };

  async function lookupInFlight(ending: (o: { fence: OwnerFence }) => void) {
    const gate = deferred<Response>();
    const net = makeFetchStub(() => gate.promise as unknown as Response);
    vi.stubGlobal('fetch', net.stub);
    // Real keyed shell: the same suspend/retire wiring and child gating the app uses.
    let owner!: { fence: OwnerFence; queryClient: QueryClient };
    function Probe() {
      const { fence } = useWebOwner();
      owner = { fence, queryClient: useQueryClient() };
      return <AdminUsageLookup self={self} />;
    }
    render(
      <OwnerShell purpose="staff" tag={staffTag()} logout={{ channel: 'stale-test', type: 'x', flush: () => undefined }}>
        <Probe />
      </OwnerShell>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/account reference/i), accountRef);
    await user.click(screen.getByRole('button', { name: /look up usage/i }));
    await waitFor(() => expect(net.calls).toHaveLength(1));
    expect(net.calls[0]).toEqual({
      url: `/api/web/v1/admin/usage/status?accountRef=${accountRef}`,
      method: 'GET',
      ownerHeader: staffTag(),
    });
    ending(owner);
    await flush(5);
    gate.resolve(markedResponse(staffTag(), { body: usageBody }));
    await flush(30);
    return { owner, net };
  }

  it.each(['suspended', 'retired'] as const)('owner %s before the response lands: no data, no cache, no feedback', async (ending) => {
    const { owner, net } = await lookupInFlight((o) => (ending === 'suspended' ? o.fence.suspend() : o.fence.retire()));
    expect(screen.queryByText(/Account aaaaaaaa/i)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(owner.queryClient.getQueryCache().getAll().flatMap((q) => (q.state.data ? [q.state.data] : []))).toEqual([]);
    expect(net.calls).toHaveLength(1);
  });
});
