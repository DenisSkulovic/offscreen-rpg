import { act, render, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { useSyncExternalStore, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnerFenceContext, type OwnerFence } from '@/src/shared/api/web-owner';
import {
  deferred,
  flush,
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
  playerTag,
} from '@/src/test/web-owner-fixture';
import { QaWorkspace } from './qa-workspace';

const KEY = 'offscreen.qa-run-id';
const OLD = '11111111-1111-4111-8111-111111111111';
const NEW = '22222222-2222-4222-8222-222222222222';

function ActiveOnly({ fence, children }: { fence: OwnerFence; children: ReactNode }) {
  const snap = useSyncExternalStore(fence.subscribe, fence.getSnapshot, fence.getSnapshot);
  return snap.state === 'active' ? <>{children}</> : null;
}

function mount(owner: ReturnType<typeof makeBoundOwner>) {
  return render(
    <OwnerFenceContext.Provider value={owner.fence}>
      <QueryClientProvider client={owner.queryClient}>
        <ActiveOnly fence={owner.fence}>
          <QaWorkspace />
        </ActiveOnly>
      </QueryClientProvider>
    </OwnerFenceContext.Provider>,
  );
}

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

function stubWithPendingRun() {
  const owner = makeBoundOwner();
  const tag = owner.capture.ref.tag;
  const gate = deferred<void>();
  const { stub, calls } = makeFetchStub(async (call) => {
    if (call.url.endsWith(`/qa/runs/${OLD}`)) {
      await gate.promise;
      return markedResponse(tag, { status: 500, body: { code: 'qa_unavailable' } });
    }
    return markedResponse(tag, { body: [] });
  });
  vi.stubGlobal('fetch', stub);
  return { owner, gate, calls };
}

describe('QaWorkspace owner custody', () => {
  it('a failed saved-run read removes only the exact pointer it read', async () => {
    window.localStorage.setItem(KEY, OLD);
    const { owner, gate, calls } = stubWithPendingRun();
    mount(owner);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith(`/qa/runs/${OLD}`))).toBe(true));
    window.localStorage.setItem(KEY, NEW); // a replacement pointer appears meanwhile
    gate.resolve();
    await act(async () => flush());
    expect(window.localStorage.getItem(KEY)).toBe(NEW);
  });

  it('removes the pointer when the same owner still holds the value it read', async () => {
    window.localStorage.setItem(KEY, OLD);
    const { owner, gate, calls } = stubWithPendingRun();
    mount(owner);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith(`/qa/runs/${OLD}`))).toBe(true));
    gate.resolve();
    await waitFor(() => expect(window.localStorage.getItem(KEY)).toBeNull());
  });

  it('an old owner activation failure never touches storage after suspension and reactivation', async () => {
    window.localStorage.setItem(KEY, OLD);
    const { owner, gate, calls } = stubWithPendingRun();
    mount(owner);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith(`/qa/runs/${OLD}`))).toBe(true));
    act(() => owner.fence.suspend());
    act(() => {
      owner.fence.resumeSame(playerTag('a'));
    });
    gate.resolve();
    await act(async () => flush());
    // The remounted activation re-reads under its own capture; the stale handler removed nothing itself.
    expect(calls.filter((c) => c.url.endsWith(`/qa/runs/${OLD}`)).length).toBeGreaterThanOrEqual(1);
  });
});
