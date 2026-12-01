import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  captureResourceGate,
  issueResourceRead,
  observeResourceRefusal,
  recoverResource,
  type PlayAdmission,
} from '@/src/shared/api/resource-read-authority';
import { playStorySnapshotQueryOptions } from '@/src/shared/api/story-snapshot-query';
import { OwnerFenceContext } from '@/src/shared/api/web-owner';
import {
  deferred,
  makeBoundOwner,
  markedResponse,
} from '@/src/test/web-owner-fixture';
import { fixtureIds, makeStorySnapshot } from '@/src/test/story-fixtures';
import { useCampaignCommand } from './use-campaign-command';

const viewerId = 'viewer-campaign';
const storyId = fixtureIds.storyId;
const ref = { viewerId, storyId, kind: 'snapshot' } as const;
type Reply = { status: number; body?: unknown };
type Call = { method: string; path: string; body: unknown };

let owner: ReturnType<typeof makeBoundOwner>;
let calls: Call[];
let route: (call: Call) => Reply | Promise<Reply>;
let modeOpen: boolean;

beforeEach(() => {
  owner = makeBoundOwner();
  calls = [];
  modeOpen = true;
  route = () => ({ status: 500 });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const call: Call = {
      method: init?.method ?? 'GET',
      path: url.pathname.replace('/api/web/v1', ''),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
    };
    calls.push(call);
    return markedResponse(owner.fence.capture().ref.tag, await route(call));
  });
});
afterEach(() => vi.unstubAllGlobals());

function gate(): PlayAdmission {
  return {
    root: captureResourceGate(owner.queryClient, ref, owner.capture),
    isCurrentMode: () => modeOpen,
  };
}
function closeGate() {
  const ticket = issueResourceRead(owner.queryClient, ref, owner.capture);
  expect(observeResourceRefusal(owner.queryClient, ticket)).toBe(true);
}
function mount(onSnapshot = vi.fn(), initial: PlayAdmission | null = gate()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <OwnerFenceContext.Provider value={owner.fence}>
      <QueryClientProvider client={owner.queryClient}>{children}</QueryClientProvider>
    </OwnerFenceContext.Provider>
  );
  const view = renderHook(
    (p: { gate: PlayAdmission | null }) =>
      useCampaignCommand(
        storyId,
        onSnapshot,
        p.gate ? { viewerId, gate: p.gate } : undefined,
      ),
    { wrapper, initialProps: { gate: initial } },
  );
  return { onSnapshot, ...view };
}
const puts = () => calls.filter((c) => c.method === 'PUT');
const body = { mode: 'x' };

describe('useCampaignCommand custody (PX-E1-06 T02)', () => {
  it('same-tick double send dispatches once', async () => {
    const hold = deferred<Reply>();
    route = () => hold.promise;
    const { result } = mount();
    act(() => {
      result.current.send('actions', body);
      result.current.send('actions', body);
    });
    await waitFor(() => expect(puts()).toHaveLength(1));
    hold.resolve({ status: 200, body: makeStorySnapshot() });
    await waitFor(() => expect(result.current.message).toBe('Saved.'));
    expect(puts()).toHaveLength(1);
  });

  it('an unknown route is refused (negative)', () => {
    const { result } = mount();
    act(() => result.current.send('not-a-route', body));
    expect(calls).toHaveLength(0);
  });

  it('a null root or closed mode denies dispatch (negative)', async () => {
    const closed: PlayAdmission = { root: null, isCurrentMode: () => true };
    const a = mount(vi.fn(), closed);
    act(() => a.result.current.send('actions', body));
    modeOpen = false;
    const b = mount();
    act(() => b.result.current.send('actions', body));
    expect(calls).toHaveLength(0);
  });

  it('refusal in flight: late success writes nothing, keeps the frozen op, then old gate cannot retry', async () => {
    const hold = deferred<Reply>();
    route = () => hold.promise;
    const { result, onSnapshot } = mount();
    act(() => result.current.send('actions', body));
    await waitFor(() => expect(puts()).toHaveLength(1));
    closeGate();
    hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 9 }) });
    await waitFor(() => expect(result.current.retry).toBe(true));
    expect(onSnapshot).not.toHaveBeenCalled();
    expect(result.current.message).toBe('');
    act(() => result.current.send());
    expect(puts()).toHaveLength(1);
  });

  it('a 409 under a refused gate does no conflict GET and no write (negative)', async () => {
    const hold = deferred<Reply>();
    route = () => hold.promise;
    const { result, onSnapshot } = mount();
    act(() => result.current.send('actions', body));
    await waitFor(() => expect(puts()).toHaveLength(1));
    closeGate();
    hold.resolve({ status: 409, body: { code: 'revision_conflict' } });
    await waitFor(() => expect(result.current.retry).toBe(true));
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(0);
    expect(onSnapshot).not.toHaveBeenCalled();
  });

  it('explicit retry after a lost ack reuses the frozen url and body; a newer attempt is not cleared by the old finally', async () => {
    let n = 0;
    const hold = deferred<Reply>();
    route = () => {
      n += 1;
      return n === 1 ? { status: 429 } : hold.promise;
    };
    const { result, onSnapshot } = mount();
    act(() => result.current.send('actions', body));
    await waitFor(() => expect(result.current.retry).toBe(true));
    act(() => {
      result.current.send();
      result.current.send();
    });
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1]!.path).toBe(puts()[0]!.path);
    expect(puts()[1]!.body).toEqual(puts()[0]!.body);
    // While the second attempt is in flight a further send is still excluded.
    act(() => result.current.send());
    expect(puts()).toHaveLength(2);
    hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 9 }) });
    await waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(1));
  });

  it('a conflict reads through the guarded reader and keeps the source marker', async () => {
    route = (c) =>
      c.method === 'PUT'
        ? { status: 409, body: { code: 'revision_conflict' } }
        : { status: 200, body: makeStorySnapshot({ viewVersion: 9 }) };
    const { result, onSnapshot } = mount();
    act(() => result.current.send('actions', body));
    await waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(1));
    expect(onSnapshot.mock.calls[0]![0]).toMatchObject({ source: 'read' });
    expect(result.current.retry).toBe(false);
  });

  it('owner change in flight gives no snapshot and no feedback (negative)', async () => {
    const hold = deferred<Reply>();
    route = () => hold.promise;
    const { result, onSnapshot } = mount();
    act(() => result.current.send('actions', body));
    await waitFor(() => expect(puts()).toHaveLength(1));
    owner.fence.retire();
    hold.resolve({ status: 200, body: makeStorySnapshot() });
    await new Promise((r) => setTimeout(r, 50));
    expect(onSnapshot).not.toHaveBeenCalled();
    expect(result.current.message).toBe('');
  });
});


async function openObserver() {
  const obs = new QueryObserver(
    owner.queryClient,
    playStorySnapshotQueryOptions(owner.capture, viewerId, storyId),
  );
  const unsub = obs.subscribe(() => {});
  await vi.waitFor(() => expect(obs.getCurrentResult().isSuccess).toBe(true));
  return { obs, unsub };
}
let snapshotVersion = 1;
/** Actual committed recovery: real observer refetch through recoverResource. */
async function recoverRoot(obs: QueryObserver<any, any, any, any, any>) {
  snapshotVersion += 1;
  const ok = await recoverResource(owner.queryClient, ref, owner.capture, (o) =>
    obs.refetch(o),
  );
  expect(ok).toBe(true);
}
const snapshotReply = (): Reply => ({
  status: 200,
  body: makeStorySnapshot({ viewVersion: snapshotVersion }),
});

describe('useCampaignCommand mounted incarnation (PX-E1-R01 T02)', () => {
  it.each([
    ['success', { status: 200, body: makeStorySnapshot({ viewVersion: 9 }) }],
    ['conflict', { status: 409, body: { code: 'revision_conflict' } }],
    ['definite 400', { status: 400, body: {} }],
  ])('a late %s after unmount writes nothing and issues no read', async (_n, late: Reply) => {
    const hold = deferred<Reply>();
    route = (c) => (c.method === 'PUT' ? hold.promise : { status: 500 });
    const { result, onSnapshot, unmount } = mount();
    act(() => result.current.send('actions', body));
    await waitFor(() => expect(puts()).toHaveLength(1));
    unmount();
    hold.resolve(late);
    await new Promise((r) => setTimeout(r, 30));
    expect(onSnapshot).not.toHaveBeenCalled();
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(0);
  });

  it('an old handler captured before unmount is refused before transport (negative)', () => {
    const { result, unmount, onSnapshot } = mount();
    const oldSend = result.current.send;
    unmount();
    act(() => oldSend('actions', body));
    expect(calls).toHaveLength(0);
    expect(onSnapshot).not.toHaveBeenCalled();
  });

  it('a still-mounted controller hidden by a mode change may still settle (completion authority)', async () => {
    const hold = deferred<Reply>();
    route = () => hold.promise;
    const { result, onSnapshot } = mount();
    act(() => result.current.send('actions', body));
    await waitFor(() => expect(puts()).toHaveLength(1));
    modeOpen = false;
    hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 9 }) });
    await waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(1));
    expect(result.current.message).toBe('Saved.');
  });

  it('committed observer recovery then explicit retry: old handler denied, new one resends the same url and body once', async () => {
    snapshotVersion = 1;
    const hold = deferred<Reply>();
    let n = 0;
    route = (c) => {
      if (c.method !== 'PUT') return snapshotReply();
      n += 1;
      return n === 1 ? hold.promise : { status: 429 };
    };
    const { obs, unsub } = await openObserver();
    const { result, rerender, onSnapshot } = mount();
    act(() => result.current.send('actions', body));
    await waitFor(() => expect(puts()).toHaveLength(1));
    closeGate();
    hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 99 }) });
    await waitFor(() => expect(result.current.retry).toBe(true));
    const oldSend = result.current.send;
    act(() => oldSend());
    expect(puts()).toHaveLength(1);
    await recoverRoot(obs);
    act(() => oldSend());
    expect(puts()).toHaveLength(1);
    rerender({ gate: gate() });
    const fresh = result.current.send;
    act(() => {
      fresh();
      fresh();
    });
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1]!.path).toBe(puts()[0]!.path);
    expect(puts()[1]!.body).toEqual(puts()[0]!.body);
    expect(onSnapshot).not.toHaveBeenCalled();
    unsub();
  });
});
