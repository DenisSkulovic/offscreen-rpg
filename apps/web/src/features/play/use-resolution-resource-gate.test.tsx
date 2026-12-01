import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  captureResourceGate,
  getResourceGate,
  issueResourceRead,
  observeResourceRefusal,
  type PlayAdmission,
} from '@/src/shared/api/resource-read-authority';
import { queryKeys } from '@/src/shared/api/query-keys';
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
function mount(initial: PlayAdmission = admission()) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <OwnerFenceContext.Provider value={owner.fence}>
      <QueryClientProvider client={owner.queryClient}>{children}</QueryClientProvider>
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
});
