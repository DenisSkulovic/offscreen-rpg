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
import { queryKeys } from '@/src/shared/api/query-keys';
import { playStorySnapshotQueryOptions } from '@/src/shared/api/story-snapshot-query';
import { OwnerFenceContext } from '@/src/shared/api/web-owner';
import {
  deferred,
  makeBoundOwner,
  markedResponse,
} from '@/src/test/web-owner-fixture';
import { makeCampaign } from '@/src/test/campaign-fixtures';
import { fixtureIds, makeStorySnapshot } from '@/src/test/story-fixtures';
import { useControlCommand } from './use-control-command';
import { usePresetSave } from './use-preset-save';
import { useResolutionRecovery } from './resolution-recovery';

const viewerId = 'viewer-control';
const storyId = fixtureIds.storyId;
const ref = { viewerId, storyId, kind: 'snapshot' } as const;
type Reply = { status: number; body?: unknown };
type Call = { method: string; path: string; body: unknown };
const input = {
  intervalId: 'interval-1',
  expectedControlRevision: 1,
  action: 'pause' as const,
};
const creative = makeCampaign().settings.creative;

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
    return markedResponse(owner.capture.ref.tag, await route(call));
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
const wrapper = ({ children }: { children: ReactNode }) => (
  <OwnerFenceContext.Provider value={owner.fence}>
    <QueryClientProvider client={owner.queryClient}>{children}</QueryClientProvider>
  </OwnerFenceContext.Provider>
);
const puts = () => calls.filter((c) => c.method === 'PUT');

describe('useControlCommand root gate (PX-E1-06 T03)', () => {
  const mountControl = (initial: PlayAdmission | undefined = gate()) =>
    renderHook(
      (p: { admission: PlayAdmission | undefined }) =>
        useControlCommand({
          viewerId,
          storyId,
          ...(p.admission ? { admission: p.admission } : {}),
        }),
      { wrapper, initialProps: { admission: initial } },
    );

  it('same-tick double submit sends one PUT and releases the attempt on settle', async () => {
    const hold = deferred<Reply>();
    route = () => hold.promise;
    const { result } = mountControl();
    act(() => {
      result.current.submit(input);
      result.current.submit(input);
    });
    await waitFor(() => expect(puts()).toHaveLength(1));
    hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 9 }) });
    await waitFor(() => expect(result.current.hasFrozen).toBe(false));
    expect(puts()).toHaveLength(1);
  });

  it('a refused gate or closed mode denies submit with no transport (negative)', () => {
    closeGate();
    const a = mountControl(gate());
    act(() => a.result.current.submit(input));
    modeOpen = false;
    owner = makeBoundOwner();
    const b = mountControl(gate());
    act(() => b.result.current.submit(input));
    expect(calls).toHaveLength(0);
  });

  it('late success after refusal keeps the frozen id, writes nothing, then an old gate cannot retry', async () => {
    const hold = deferred<Reply>();
    route = () => hold.promise;
    const { result } = mountControl();
    act(() => result.current.submit(input));
    await waitFor(() => expect(puts()).toHaveLength(1));
    closeGate();
    hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 9 }) });
    await waitFor(() => expect(result.current.canRetrySame).toBe(true));
    expect(result.current.error).toBe('');
    expect(result.current.hasFrozen).toBe(true);
    act(() => result.current.retryFrozen());
    expect(puts()).toHaveLength(1);
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(0);
  });

  it('explicit retry reuses the same id and body once, even when called twice', async () => {
    let n = 0;
    const hold = deferred<Reply>();
    route = () => {
      n += 1;
      return n === 1 ? { status: 429 } : hold.promise;
    };
    const { result } = mountControl();
    act(() => result.current.submit(input));
    await waitFor(() => expect(result.current.canRetrySame).toBe(true));
    act(() => {
      result.current.retryFrozen();
      result.current.retryFrozen();
    });
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1]!.path).toBe(puts()[0]!.path);
    expect(puts()[1]!.body).toEqual(puts()[0]!.body);
    hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 9 }) });
    await waitFor(() => expect(result.current.hasFrozen).toBe(false));
    expect(puts()).toHaveLength(2);
  });

  it('a 409 under a refused gate does no conflict GET (negative)', async () => {
    const hold = deferred<Reply>();
    route = () => hold.promise;
    const { result } = mountControl();
    act(() => result.current.submit(input));
    await waitFor(() => expect(puts()).toHaveLength(1));
    closeGate();
    hold.resolve({ status: 409, body: { code: 'conflict' } });
    await waitFor(() => expect(result.current.canRetrySame).toBe(true));
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(0);
  });

  it('a 409 on an open gate reads through the guarded reader', async () => {
    route = (c) =>
      c.method === 'PUT'
        ? { status: 409, body: { code: 'conflict' } }
        : { status: 200, body: makeStorySnapshot({ viewVersion: 9 }) };
    const { result } = mountControl();
    act(() => result.current.submit(input));
    await waitFor(() => expect(result.current.hasFrozen).toBe(false));
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(1);
  });
});

describe('usePresetSave custody (PX-E1-06 T03)', () => {
  const mountPreset = (initial: PlayAdmission | null = gate()) =>
    renderHook(
      (p: { admission: PlayAdmission | null }) =>
        usePresetSave(viewerId, p.admission ?? undefined),
      { wrapper, initialProps: { admission: initial } },
    );
  const preset = (id: string) => ({ id, name: 'n', creative });
  const lastId = () => puts().at(-1)!.path.split('/').at(-1)!;

  it('same-tick double save sends one PUT; success with the frozen id clears', async () => {
    const hold = deferred<Reply>();
    route = () => hold.promise;
    const { result } = mountPreset();
    act(() => {
      result.current.save({ name: 'n', creative });
      result.current.save({ name: 'n', creative });
    });
    await waitFor(() => expect(puts()).toHaveLength(1));
    hold.resolve({ status: 200, body: preset(lastId()) });
    await waitFor(() => expect(result.current.message).toBe('Private preset saved.'));
    expect(result.current.frozenId).toBeNull();
  });

  it('a returned preset with the wrong id keeps the frozen request (negative)', async () => {
    route = () => ({ status: 200, body: preset('someone-else') });
    const { result } = mountPreset();
    act(() => result.current.save({ name: 'n', creative }));
    await waitFor(() => expect(result.current.canRetry).toBe(true));
    expect(result.current.frozenId).not.toBeNull();
    expect(result.current.message).not.toBe('Private preset saved.');
  });

  it('refusal in flight keeps the frozen id with no feedback, and an old gate cannot retry', async () => {
    const hold = deferred<Reply>();
    route = () => hold.promise;
    const { result } = mountPreset();
    act(() => result.current.save({ name: 'n', creative }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    const id = lastId();
    closeGate();
    hold.resolve({ status: 200, body: preset(id) });
    await waitFor(() => expect(result.current.canRetry).toBe(true));
    expect(result.current.message).toBe('');
    expect(result.current.frozenId).toBe(id);
    act(() => result.current.retry());
    expect(puts()).toHaveLength(1);
  });

  it('a save with an unresolved frozen request retries the same captured body', async () => {
    let n = 0;
    route = () => {
      n += 1;
      return n === 1 ? { status: 429 } : { status: 200, body: preset(lastId()) };
    };
    const { result } = mountPreset();
    act(() => result.current.save({ name: 'first', creative }));
    await waitFor(() => expect(result.current.canRetry).toBe(true));
    act(() => result.current.save({ name: 'changed', creative }));
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1]!.path).toBe(puts()[0]!.path);
    expect((puts()[1]!.body as { name: string }).name).toBe('first');
  });

  it('account-only saves (no admission) still work with a refused story gate', async () => {
    closeGate();
    route = () => ({ status: 200, body: preset(lastId()) });
    const { result } = mountPreset(null);
    act(() => result.current.save({ name: 'n', creative }));
    await waitFor(() => expect(result.current.message).toBe('Private preset saved.'));
    expect(puts()).toHaveLength(1);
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

describe('owner controllers mounted incarnation (PX-E1-R01 T02)', () => {
  const cacheKey = () => queryKeys.storySnapshot(viewerId, storyId);
  const mountControl = (initial: PlayAdmission = gate()) =>
    renderHook(
      (p: { admission: PlayAdmission }) =>
        useControlCommand({ viewerId, storyId, admission: p.admission }),
      { wrapper, initialProps: { admission: initial } },
    );
  const mountPreset = (initial: PlayAdmission = gate()) =>
    renderHook(
      (p: { admission: PlayAdmission }) => usePresetSave(viewerId, p.admission),
      { wrapper, initialProps: { admission: initial } },
    );
  const mountRecovery = (onSnapshot = vi.fn(), initial: PlayAdmission = gate()) => {
    const view = renderHook(
      (p: { admission: PlayAdmission }) =>
        useResolutionRecovery({ viewerId, storyId, onSnapshot, admission: p.admission }),
      { wrapper, initialProps: { admission: initial } },
    );
    return { onSnapshot, ...view };
  };

  it.each([
    ['success', { status: 200, body: makeStorySnapshot({ viewVersion: 9 }) }],
    ['conflict', { status: 409, body: { code: 'conflict' } }],
  ])('control: a late %s after unmount writes no cache and reads nothing', async (_n, late: Reply) => {
    const hold = deferred<Reply>();
    route = (c) => (c.method === 'PUT' ? hold.promise : { status: 500 });
    const { result, unmount } = mountControl();
    act(() => result.current.submit(input));
    await waitFor(() => expect(puts()).toHaveLength(1));
    unmount();
    hold.resolve(late);
    await new Promise((r) => setTimeout(r, 30));
    expect(owner.queryClient.getQueryData(cacheKey())).toBeUndefined();
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(0);
  });

  it('control: an old handler after unmount is refused before transport; a hidden mounted controller still settles', async () => {
    const a = mountControl();
    const oldSubmit = a.result.current.submit;
    a.unmount();
    act(() => oldSubmit(input));
    expect(puts()).toHaveLength(0);
    const hold = deferred<Reply>();
    route = () => hold.promise;
    const b = mountControl();
    act(() => b.result.current.submit(input));
    await waitFor(() => expect(puts()).toHaveLength(1));
    modeOpen = false;
    hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 9 }) });
    await waitFor(() => expect(b.result.current.hasFrozen).toBe(false));
    expect(owner.queryClient.getQueryData(cacheKey())).toBeDefined();
  });

  it('control: committed observer recovery then deliberate retry resends the original id once', async () => {
    snapshotVersion = 1;
    const hold = deferred<Reply>();
    let n = 0;
    route = (c) => {
      if (c.method !== 'PUT') return snapshotReply();
      n += 1;
      return n === 1 ? hold.promise : { status: 429 };
    };
    const { obs, unsub } = await openObserver();
    const { result, rerender } = mountControl();
    act(() => result.current.submit(input));
    await waitFor(() => expect(puts()).toHaveLength(1));
    closeGate();
    hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 99 }) });
    await waitFor(() => expect(result.current.canRetrySame).toBe(true));
    const oldRetry = result.current.retryFrozen;
    await recoverRoot(obs);
    act(() => oldRetry());
    expect(puts()).toHaveLength(1);
    rerender({ admission: gate() });
    const fresh = result.current.retryFrozen;
    act(() => {
      fresh();
      fresh();
    });
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1]!.path).toBe(puts()[0]!.path);
    expect(puts()[1]!.body).toEqual(puts()[0]!.body);
    unsub();
  });

  it('preset: a late success after unmount invalidates nothing; old handler refused', async () => {
    const hold = deferred<Reply>();
    route = () => hold.promise;
    const invalidate = vi.spyOn(owner.queryClient, 'invalidateQueries');
    const { result, unmount } = mountPreset();
    act(() => result.current.save({ name: 'n', creative }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    const id = puts()[0]!.path.split('/').at(-1)!;
    const oldSave = result.current.save;
    unmount();
    hold.resolve({ status: 200, body: { id, name: 'n', creative } });
    await new Promise((r) => setTimeout(r, 30));
    expect(invalidate).not.toHaveBeenCalled();
    act(() => oldSave({ name: 'n', creative }));
    expect(puts()).toHaveLength(1);
  });

  it('preset: committed observer recovery then retry reuses the frozen id once', async () => {
    snapshotVersion = 1;
    const hold = deferred<Reply>();
    let n = 0;
    route = (c) => {
      if (c.method !== 'PUT') return snapshotReply();
      n += 1;
      return n === 1 ? hold.promise : { status: 429 };
    };
    const { obs, unsub } = await openObserver();
    const { result, rerender } = mountPreset();
    act(() => result.current.save({ name: 'n', creative }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    const id = puts()[0]!.path.split('/').at(-1)!;
    closeGate();
    hold.resolve({ status: 200, body: { id, name: 'n', creative } });
    await waitFor(() => expect(result.current.canRetry).toBe(true));
    const oldRetry = result.current.retry;
    await recoverRoot(obs);
    act(() => oldRetry());
    expect(puts()).toHaveLength(1);
    rerender({ admission: gate() });
    const fresh = result.current.retry;
    act(() => {
      fresh();
      fresh();
    });
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1]!.path).toBe(puts()[0]!.path);
    expect(puts()[1]!.body).toEqual(puts()[0]!.body);
    unsub();
  });

  it.each([
    ['retry', true],
    ['refresh', false],
  ])('recovery %s: a late completion after unmount never writes or clears', async (_n, isRetry) => {
    const hold = deferred<Reply>();
    route = () => hold.promise;
    const { result, unmount, onSnapshot } = mountRecovery();
    act(() => {
      void result.current.act(isRetry);
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    unmount();
    hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 9 }) });
    await new Promise((r) => setTimeout(r, 30));
    expect(onSnapshot).not.toHaveBeenCalled();
  });

  it('recovery: a retry refused in flight keeps the same retry id for the deliberate retry after committed recovery', async () => {
    snapshotVersion = 1;
    const hold = deferred<Reply>();
    let n = 0;
    route = (c) => {
      if (c.method !== 'PUT') return snapshotReply();
      n += 1;
      return n === 1 ? hold.promise : { status: 200, body: makeStorySnapshot({ viewVersion: 120 }) };
    };
    const { obs, unsub } = await openObserver();
    const { result, rerender, onSnapshot } = mountRecovery();
    act(() => {
      void result.current.act(true);
    });
    await waitFor(() => expect(puts()).toHaveLength(1));
    closeGate();
    hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 99 }) });
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(onSnapshot).not.toHaveBeenCalled();
    await recoverRoot(obs);
    rerender({ admission: gate() });
    await act(async () => result.current.act(true));
    expect(puts()).toHaveLength(2);
    expect(puts()[1]!.path).toBe(puts()[0]!.path);
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    unsub();
  });
});
