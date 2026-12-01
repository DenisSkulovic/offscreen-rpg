import { StrictMode, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  captureResourceGate,
  getResourceGate,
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
import { fixtureIds, makeStorySnapshot } from '@/src/test/story-fixtures';
import { useResolutionCommand } from './use-resolution-command';

const viewerId = 'viewer-gate';
const storyId = fixtureIds.storyId;
const operationId = '44444444-4444-4444-8444-444444444444';
const digest = 'ab'.repeat(32);
const ref = { viewerId, storyId, kind: 'snapshot' } as const;
const storageKey = `offscreen:resolution-intent:v1:${viewerId}:${storyId}`;
const choice = {
  expectedRevision: 1,
  interactionId: fixtureIds.interactionId,
  optionId: 'walk',
};
type Call = { method: string; path: string; body: unknown };
type Reply = { status: number; body?: unknown };

let owner: ReturnType<typeof makeBoundOwner>;
let calls: Call[];
let route: (call: Call) => Reply | Promise<Reply>;
let modeOpen: boolean;

beforeEach(() => {
  owner = makeBoundOwner();
  calls = [];
  modeOpen = true;
  sessionStorage.clear();
  route = () => ({ status: 500 });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const call: Call = {
      method: init?.method ?? 'GET',
      path: url.pathname.replace('/api/web/v1', ''),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
    };
    calls.push(call);
    const settled = await route(call);
    return markedResponse(owner.capture.ref.tag, settled);
  });
});
afterEach(() => vi.unstubAllGlobals());

function admission(): PlayAdmission {
  return {
    root: captureResourceGate(owner.queryClient, ref, owner.capture),
    isCurrentMode: () => modeOpen,
  };
}
function closeGate() {
  const ticket = issueResourceRead(owner.queryClient, ref, owner.capture);
  expect(observeResourceRefusal(owner.queryClient, ticket)).toBe(true);
  expect(getResourceGate(owner.queryClient, ref).refused).toBe(true);
}
function mount(initial: PlayAdmission = admission(), strict = false) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <OwnerFenceContext.Provider value={owner.fence}>
      <QueryClientProvider client={owner.queryClient}>
        {strict ? <StrictMode>{children}</StrictMode> : children}
      </QueryClientProvider>
    </OwnerFenceContext.Provider>
  );
  return renderHook(
    (p: { admission: PlayAdmission }) =>
      useResolutionCommand({ viewerId, storyId, admission: p.admission }),
    { wrapper, initialProps: { admission: initial } },
  );
}
const puts = () => calls.filter((c) => c.method === 'PUT');
function seedEnvelope(op = operationId) {
  sessionStorage.setItem(
    storageKey,
    JSON.stringify({
      version: 1,
      kind: 'resolution',
      viewerId,
      storyId,
      operationId: op,
      endpoint: `/api/stories/${storyId}/resolutions/${op}`,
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
}
/** Receipt echoing the live frozen envelope (random operation id, real digest). */
function liveReceipt(call: Call, over: Record<string, unknown> = {}) {
  const stored = JSON.parse(sessionStorage.getItem(storageKey) ?? '{}');
  const op = /resolutions\/([^/]+)\/receipt/.exec(call.path)?.[1];
  return receipt({ operationId: op, requestDigest: stored.requestDigest, ...over });
}
const receipt = (over: Record<string, unknown> = {}) => ({
  operationId,
  storyId,
  state: 'settled',
  viewVersion: 5,
  resolutionVersion: 1,
  reason: null,
  recovery: null,
  requestDigest: digest,
  ...over,
});

describe('resolution command root gate (PX-E1-06 T01)', () => {
  it('refusal during the digest stores nothing and sends no PUT (negative)', async () => {
    const { result } = mount();
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.submitChoice(choice);
    });
    closeGate();
    await act(async () => pending);
    expect(puts()).toHaveLength(0);
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    expect(result.current.intentStatus).toBe('idle');
  });

  it('an old captured click after refusal is denied at invocation', async () => {
    const { result } = mount();
    const oldSubmit = result.current.submitChoice;
    closeGate();
    await act(async () => oldSubmit(choice));
    expect(calls).toHaveLength(0);
    expect(sessionStorage.getItem(storageKey)).toBeNull();
  });

  it('a mode that is no longer current denies dispatch (negative)', async () => {
    const { result } = mount();
    modeOpen = false;
    await act(async () => result.current.submitChoice(choice));
    expect(calls).toHaveLength(0);
  });

  it('late success after refusal retains the frozen operation, writes nothing and clears nothing', async () => {
    const seeded = makeStorySnapshot();
    owner.queryClient.setQueryData(queryKeys.storySnapshot(viewerId, storyId), seeded);
    const hold = deferred<Reply>();
    route = (c) => (c.method === 'PUT' ? hold.promise : { status: 500 });
    const { result } = mount();
    await act(async () => result.current.submitChoice(choice));
    await waitFor(() => expect(puts()).toHaveLength(1));
    closeGate();
    await act(async () => {
      hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 9 }) });
    });
    await waitFor(() => expect(result.current.intentStatus).toBe('awaiting_ack'));
    expect(owner.queryClient.getQueryData(queryKeys.storySnapshot(viewerId, storyId))).toBe(seeded);
    expect(sessionStorage.getItem(storageKey)).not.toBeNull();
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(0);
    // The old gate cannot drive a retry either.
    await act(async () => result.current.retryFrozen());
    expect(puts()).toHaveLength(1);
  });

  it('explicit retry reuses the same operation id and body; same-tick retry sends once', async () => {
    let n = 0;
    const hold = deferred<Reply>();
    route = (c) => {
      if (c.method !== 'PUT') return { status: 500 };
      n += 1;
      return n === 1 ? { status: 429 } : hold.promise;
    };
    const { result } = mount();
    await act(async () => result.current.submitChoice(choice));
    await waitFor(() => expect(result.current.intentStatus).toBe('awaiting_ack'));
    const first = puts()[0]!;
    act(() => {
      result.current.retryFrozen();
      result.current.retryFrozen();
    });
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1]!.path).toBe(first.path);
    expect(puts()[1]!.body).toEqual(first.body);
    await act(async () => {
      hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 9 }) });
    });
    await waitFor(() => expect(result.current.intentStatus).toBe('admitted'));
    expect(puts()).toHaveLength(2);
  });

  it('terminal receipt concurrent with snapshot 404 clears only the exact pointer, no write, gate stays closed', async () => {
    seedEnvelope();
    route = (c) =>
      c.path.endsWith('/receipt')
        ? { status: 200, body: receipt() }
        : { status: 404, body: { code: 'story_not_found' } };
    const { result } = mount();
    await waitFor(() => expect(result.current.intentStatus).toBe('idle'));
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    expect(getResourceGate(owner.queryClient, ref).refused).toBe(true);
    expect(owner.queryClient.getQueryData(queryKeys.storySnapshot(viewerId, storyId))).toBeUndefined();
  });

  it.each([
    ['wrong story', { storyId: '55555555-5555-4555-8555-555555555555' }],
    ['wrong operation', { operationId: '66666666-6666-4666-8666-666666666666' }],
    ['wrong digest', { requestDigest: 'cd'.repeat(32) }],
  ])('a receipt with %s never clears and blocks resend (negative)', async (_n, over) => {
    seedEnvelope();
    route = (c) =>
      c.path.endsWith('/receipt')
        ? { status: 200, body: receipt(over) }
        : { status: 200, body: makeStorySnapshot() };
    const { result } = mount();
    await waitFor(() => expect(result.current.intentStatus).toBe('blocked'));
    expect(sessionStorage.getItem(storageKey)).not.toBeNull();
    expect(result.current.canRetrySame).toBe(false);
    await act(async () => result.current.retryFrozen());
    expect(puts()).toHaveLength(0);
  });

  it('a nonterminal receipt keeps the operation admitted and uncleared', async () => {
    seedEnvelope();
    route = (c) =>
      c.path.endsWith('/receipt')
        ? { status: 200, body: receipt({ state: 'processing' }) }
        : { status: 200, body: makeStorySnapshot() };
    const { result } = mount();
    await waitFor(() => expect(result.current.intentStatus).toBe('admitted'));
    expect(sessionStorage.getItem(storageKey)).not.toBeNull();
  });

  it('a stale empty-resolution snapshot cannot clear: only the receipt decides', async () => {
    seedEnvelope();
    let phase = 'processing';
    route = (c) =>
      c.path.endsWith('/receipt')
        ? phase === 'processing'
          ? { status: 200, body: receipt({ state: 'processing' }) }
          : { status: 404, body: {} }
        : { status: 200, body: makeStorySnapshot({ resolution: null }) };
    const { result } = mount();
    await waitFor(() => expect(result.current.intentStatus).toBe('admitted'));
    phase = 'missing';
    await act(async () => result.current.checkReceiptAfterSnapshot(7));
    await waitFor(() => expect(result.current.intentStatus).toBe('blocked'));
    expect(sessionStorage.getItem(storageKey)).not.toBeNull();
    phase = 'settled-later';
    route = (c) =>
      c.path.endsWith('/receipt') ? { status: 200, body: receipt() } : { status: 500 };
    await act(async () => result.current.checkSavedChoice());
    await waitFor(() => expect(result.current.intentStatus).toBe('idle'));
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    expect(puts()).toHaveLength(0);
  });

  it.each([
    ['success snapshot', { status: 200, body: makeStorySnapshot({ viewVersion: 9 }) }],
    ['definite 400 rejection', { status: 400, body: {} }],
  ])(
    'a late %s after unmount and same-owner remount cannot write, clear or alter newer custody',
    async (_name, late: Reply) => {
      const seeded = makeStorySnapshot();
      owner.queryClient.setQueryData(queryKeys.storySnapshot(viewerId, storyId), seeded);
      const hold = deferred<Reply>();
      route = (c) => {
        if (c.method === 'PUT') return hold.promise;
        return c.path.endsWith('/receipt')
          ? { status: 200, body: liveReceipt(c, { state: 'processing' }) }
          : { status: 500 };
      };
      const first = mount();
      await act(async () => first.result.current.submitChoice(choice));
      await waitFor(() => expect(puts()).toHaveLength(1));
      const raw = sessionStorage.getItem(storageKey);
      expect(raw).not.toBeNull();
      first.unmount();
      const second = mount();
      await waitFor(() => expect(second.result.current.intentStatus).toBe('admitted'));
      const newerEnvelope = second.result.current.envelope;
      await act(async () => {
        hold.resolve(late);
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(owner.queryClient.getQueryData(queryKeys.storySnapshot(viewerId, storyId))).toBe(seeded);
      expect(sessionStorage.getItem(storageKey)).toBe(raw);
      expect(second.result.current.intentStatus).toBe('admitted');
      expect(second.result.current.envelope).toBe(newerEnvelope);
      expect(puts()).toHaveLength(1);
    },
  );

  it.each([
    ['settled', 'idle'],
    ['processing', 'admitted'],
  ])('Strict Mode setup/cleanup/replay still recovers a %s receipt', async (state, expected) => {
    seedEnvelope();
    route = (c) =>
      c.path.endsWith('/receipt')
        ? { status: 200, body: receipt({ state }) }
        : { status: 200, body: makeStorySnapshot() };
    const { result } = mount(admission(), true);
    await waitFor(() => expect(result.current.intentStatus).toBe(expected));
    expect(sessionStorage.getItem(storageKey) === null).toBe(state === 'settled');
    expect(puts()).toHaveLength(0);
    // A busy replay lock never persists: the next explicit check is not blocked.
    const before = calls.filter((c) => c.path.endsWith('/receipt')).length;
    if (state !== 'settled') {
      await act(async () => result.current.checkSavedChoice());
      await waitFor(() =>
        expect(calls.filter((c) => c.path.endsWith('/receipt')).length).toBeGreaterThan(before),
      );
    }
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
  async function recoverRoot(obs: QueryObserver<any, any, any, any, any>) {
    snapshotVersion += 1;
    const ok = await recoverResource(owner.queryClient, ref, owner.capture, (o) => obs.refetch(o));
    expect(ok).toBe(true);
  }
  const receiptCalls = () => calls.filter((c) => c.path.endsWith('/receipt'));
  const snapshotReply = (): Reply => ({
    status: 200,
    body: makeStorySnapshot({ viewVersion: snapshotVersion }),
  });

  it('root recovery during a busy attempt stays pending and performs one exact receipt check after release', async () => {
    snapshotVersion = 1;
    const hold = deferred<Reply>();
    route = (c) => {
      if (c.method === 'PUT') return hold.promise;
      return c.path.endsWith('/receipt')
        ? { status: 200, body: liveReceipt(c, { state: 'processing' }) }
        : snapshotReply();
    };
    const { obs, unsub } = await openObserver();
    const { result, rerender } = mount();
    await act(async () => result.current.submitChoice(choice));
    await waitFor(() => expect(puts()).toHaveLength(1));
    closeGate();
    await recoverRoot(obs);
    // Recovered token arrives while the PUT lock is still held.
    rerender({ admission: admission() });
    rerender({ admission: admission() });
    expect(receiptCalls()).toHaveLength(0);
    await act(async () => {
      hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 99 }) });
    });
    await waitFor(() => expect(receiptCalls()).toHaveLength(1));
    await waitFor(() => expect(result.current.intentStatus).toBe('admitted'));
    // Same barrier again never rechecks (no polling, no loop); one PUT only.
    rerender({ admission: admission() });
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(receiptCalls()).toHaveLength(1);
    expect(puts()).toHaveLength(1);
    expect(receiptCalls()[0]!.path).toContain(`/${(result.current.envelope as { operationId: string }).operationId}`);
    unsub();
  });

  it('Query-observer recovery plus explicit retry: old handler denied, new handler resends the original operation once', async () => {
    snapshotVersion = 1;
    const hold = deferred<Reply>();
    let putCount = 0;
    route = (c) => {
      if (c.method === 'PUT') {
        putCount += 1;
        return putCount === 1 ? hold.promise : { status: 429 };
      }
      return c.path.endsWith('/receipt') ? { status: 404, body: {} } : snapshotReply();
    };
    const { obs, unsub } = await openObserver();
    const { result, rerender } = mount();
    await act(async () => result.current.submitChoice(choice));
    await waitFor(() => expect(puts()).toHaveLength(1));
    closeGate();
    await act(async () => {
      hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 99 }) });
    });
    await waitFor(() => expect(result.current.intentStatus).toBe('awaiting_ack'));
    const oldRetry = result.current.retryFrozen;
    await act(async () => oldRetry());
    expect(puts()).toHaveLength(1);
    await recoverRoot(obs);
    rerender({ admission: admission() });
    await waitFor(() => expect(receiptCalls()).toHaveLength(1));
    await waitFor(() => expect(result.current.intentStatus).toBe('blocked'));
    await act(async () => oldRetry());
    expect(puts()).toHaveLength(1);
    const first = puts()[0]!;
    const fresh = result.current.retryFrozen;
    act(() => {
      fresh();
      fresh();
    });
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1]!.path).toBe(first.path);
    expect(puts()[1]!.body).toEqual(first.body);
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(puts()).toHaveLength(2);
    unsub();
  });

  it('marked receipt 503 suspends the owner fence only: resource gate, frozen operation and PUT count are unchanged; same-owner resume then explicit retry resends once', async () => {
    snapshotVersion = 1;
    const hold = deferred<Reply>();
    let putCount = 0;
    let receiptStatus = 404;
    route = (c) => {
      if (c.method === 'PUT') {
        putCount += 1;
        return putCount === 1 ? hold.promise : { status: 429 };
      }
      return c.path.endsWith('/receipt') ? { status: receiptStatus, body: {} } : snapshotReply();
    };
    const { obs, unsub } = await openObserver();
    const { result, rerender } = mount();
    await act(async () => result.current.submitChoice(choice));
    await waitFor(() => expect(puts()).toHaveLength(1));
    closeGate();
    await act(async () => {
      hold.resolve({ status: 200, body: makeStorySnapshot({ viewVersion: 99 }) });
    });
    await waitFor(() => expect(result.current.intentStatus).toBe('awaiting_ack'));
    const first = puts()[0]!;
    const rawBefore = sessionStorage.getItem(storageKey);
    expect(rawBefore).not.toBeNull();
    await recoverRoot(obs);
    const recovered = getResourceGate(owner.queryClient, ref);
    expect(recovered.refused).toBe(false);
    const staleCapture = owner.capture;

    // The recovery-triggered receipt check now meets a MARKED 503.
    receiptStatus = 503;
    const receiptsBefore = receiptCalls().length;
    rerender({ admission: admission() });
    await waitFor(() => expect(receiptCalls().length).toBe(receiptsBefore + 1));
    await waitFor(() => expect(owner.fence.getState()).toBe('suspended'));
    expect(owner.fence.isCurrent(staleCapture)).toBe(false);
    // Resource authority is independent: identical gate, no new refusal watermark.
    expect(getResourceGate(owner.queryClient, ref)).toEqual(recovered);
    expect(sessionStorage.getItem(storageKey)).toBe(rawBefore);
    expect(puts()).toHaveLength(1);

    // Authoritative same-owner revalidation keeps resource custody as recovery left it.
    expect(owner.fence.resumeSame(owner.capture.ref.tag)).toBe(true);
    expect(owner.fence.getState()).toBe('active');
    expect(getResourceGate(owner.queryClient, ref)).toEqual(recovered);
    expect(sessionStorage.getItem(storageKey)).toBe(rawBefore);
    expect(puts()).toHaveLength(1);

    // Only an explicit same-ID retry sends, exactly once, with the original body.
    const resumed = owner.fence.capture();
    expect(resumed).not.toBe(staleCapture);
    const root = captureResourceGate(owner.queryClient, ref, resumed);
    expect(root).not.toBeNull();
    rerender({ admission: { root, isCurrentMode: () => modeOpen } });
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(puts()).toHaveLength(1);
    // The 503 neither settled nor authorized anything: the operation is still awaiting ack.
    expect(result.current.intentStatus).toBe('awaiting_ack');
    const fresh = result.current.retryFrozen;
    act(() => {
      fresh();
      fresh();
    });
    await waitFor(() => expect(puts()).toHaveLength(2));
    expect(puts()[1]!.path).toBe(first.path);
    expect(puts()[1]!.body).toEqual(first.body);
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(puts()).toHaveLength(2);
    expect(getResourceGate(owner.queryClient, ref)).toEqual(recovered);
    unsub();
  });
});
