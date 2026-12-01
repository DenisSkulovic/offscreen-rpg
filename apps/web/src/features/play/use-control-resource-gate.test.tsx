import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  captureResourceGate,
  issueResourceRead,
  observeResourceRefusal,
  type PlayAdmission,
} from '@/src/shared/api/resource-read-authority';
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
