import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSyncExternalStore } from 'react';
import { OwnerFenceContext, type OwnerFence } from '@/src/shared/api/web-owner';
import {
  WEB_V1_PREFIX,
  WebProtocolError,
} from '@/src/shared/api/web-transport';
import {
  deferred,
  flush,
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
  type FetchCall,
} from '@/src/test/web-owner-fixture';
import { fixtureIds, makeStorySnapshot } from '@/src/test/story-fixtures';
import { readChamberInspector, readQaCases } from './transport';
import { readLabCommands } from './lab-transport';
import { useChamberPlay } from './use-chamber-play';
import { useLabWorkbench } from './use-lab-workbench';

const runId = '44444444-4444-4444-8444-444444444444';
const storyId = fixtureIds.storyId;
const openBody = {
  runId,
  snapshot: {
    runId,
    lane: 'bench-policy',
    lifecycle: 'prepared',
    revision: 0,
    seed: 141,
    fixtureHash: null,
    nextOrdinal: 1,
    breakpoint: null,
    evidenceTier: 'bench-policy',
  },
  scenarioId: 'activity-clock-wait-eighty',
  scenarioVersion: 1,
  lane: 'bench-policy',
  unavailableReason: null,
};
const runBody = {
  runId,
  snapshot: openBody.snapshot,
  scenarioId: 'activity-clock-wait-eighty',
  scenarioVersion: 1,
  lastObservation: null,
  lastDelta: null,
  evidence: null,
};

const scenario = {
  id: 'activity-clock-wait-eighty',
  version: 1,
  name: 'Eighty-percent clock-wait',
  family: 'finite-action',
  costClass: 'offline',
  searchTags: ['activity'],
  availabilityPerLane: { 'bench-policy': { state: 'available' } },
};

function wrapperFor(owner: ReturnType<typeof makeBoundOwner>) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <OwnerFenceContext.Provider value={owner.fence}>
        <QueryClientProvider client={owner.queryClient}>
          {children}
        </QueryClientProvider>
      </OwnerFenceContext.Provider>
    );
  };
}

/**
 * Mirrors the production keyed shell: children render only while the fence is
 * active (owner-page-boundary), so an inactive owner unmounts the hook and a
 * resume remounts it fresh.
 */
function ActiveOnly({ fence, children }: { fence: OwnerFence; children: ReactNode }) {
  const snap = useSyncExternalStore(fence.subscribe, fence.getSnapshot, fence.getSnapshot);
  return snap.state === 'active' ? <>{children}</> : null;
}

function gatedWrapperFor(owner: ReturnType<typeof makeBoundOwner>) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <OwnerFenceContext.Provider value={owner.fence}>
        <QueryClientProvider client={owner.queryClient}>
          <ActiveOnly fence={owner.fence}>{children}</ActiveOnly>
        </QueryClientProvider>
      </OwnerFenceContext.Provider>
    );
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('optional Chamber scope (transport leaves)', () => {
  it('uses versioned routes and the owner header; never an unversioned fetch', async () => {
    const owner = makeBoundOwner();
    const tag = owner.capture.ref.tag;
    const { stub, calls } = makeFetchStub((call) =>
      markedResponse(tag, {
        body: call.url.includes('/lab/commands') ? [] : [],
      }),
    );
    vi.stubGlobal('fetch', stub);
    await readLabCommands(owner.capture);
    await readQaCases(owner.capture);
    expect(calls.map((c) => c.url)).toEqual([
      `${WEB_V1_PREFIX}/chamber-tools/lab/commands`,
      `${WEB_V1_PREFIX}/chamber-tools/qa/cases`,
    ]);
    expect(calls.every((c) => c.ownerHeader === tag)).toBe(true);
    expect(calls.some((c) => !c.url.startsWith('/api/web/v1/'))).toBe(false);
  });

  it('a missing extension is not success: unmarked 404 is a protocol failure and suspends the owner', async () => {
    const owner = makeBoundOwner();
    const { stub } = makeFetchStub(
      () => new Response('{}', { status: 404 }), // no protocol marker
    );
    vi.stubGlobal('fetch', stub);
    await expect(
      readChamberInspector(owner.capture, storyId),
    ).rejects.toBeInstanceOf(WebProtocolError);
    expect(owner.fence.getState()).toBe('suspended');
  });

  it('disabled extension stays disabled: marked 404 yields null inspector and a lab error, no fallback fetch', async () => {
    const owner = makeBoundOwner();
    const tag = owner.capture.ref.tag;
    const { stub, calls } = makeFetchStub(() =>
      markedResponse(tag, { status: 404, body: { code: 'not_found' } }),
    );
    vi.stubGlobal('fetch', stub);
    await expect(
      readChamberInspector(owner.capture, storyId),
    ).resolves.toBeNull();
    await expect(readLabCommands(owner.capture)).rejects.toThrow(
      /not_found|lab_unavailable/,
    );
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.url.startsWith(`${WEB_V1_PREFIX}/`))).toBe(true);
    expect(owner.fence.getState()).toBe('active');
  });

  it('does not dispatch from a suspended capture', async () => {
    const owner = makeBoundOwner();
    const { stub, calls } = makeFetchStub(() => markedResponse(null));
    vi.stubGlobal('fetch', stub);
    owner.fence.suspend();
    await expect(readLabCommands(owner.capture)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});

describe('useLabWorkbench stale completions', () => {
  function labStub(
    owner: ReturnType<typeof makeBoundOwner>,
    command?: (call: FetchCall) => Promise<Response>,
  ) {
    const tag = owner.capture.ref.tag;
    return makeFetchStub((call) => {
      if (call.method === 'PUT' && call.url.endsWith('/lab/runs')) {
        return markedResponse(tag, { body: openBody });
      }
      if (call.method === 'PUT' && call.url.includes('/commands/')) {
        return command!(call) as unknown as Response;
      }
      if (call.url.includes(`/lab/runs/${runId}`)) {
        return markedResponse(tag, { body: runBody });
      }
      if (call.url.includes('/lab/scenarios')) {
        return markedResponse(tag, { body: [scenario] });
      }
      return markedResponse(tag, { body: [] });
    });
  }

  async function opened(owner: ReturnType<typeof makeBoundOwner>) {
    const hook = renderHook(() => useLabWorkbench('viewer-x'), {
      wrapper: gatedWrapperFor(owner),
    });
    await waitFor(() => expect(hook.result.current.scenarios).toHaveLength(1));
    act(() => hook.result.current.open());
    await waitFor(() => expect(hook.result.current.runId).toBe(runId));
    expect(hook.result.current.status).toBe(
      'opened activity-clock-wait-eighty@1',
    );
    return hook;
  }

  it('captures before the await and sends the owner header on queries and mutations', async () => {
    const owner = makeBoundOwner();
    const { stub, calls } = labStub(owner);
    vi.stubGlobal('fetch', stub);
    await opened(owner);
    expect(calls.length).toBeGreaterThanOrEqual(3);
    expect(calls.every((c) => c.ownerHeader === owner.capture.ref.tag)).toBe(true);
    expect(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/lab/runs'))).toBe(true);
  });

  it.each(['suspend', 'retire'] as const)(
    'stale command completion after %s cannot set status/replay or invalidate',
    async (how) => {
      const owner = makeBoundOwner();
      const gate = deferred<Response>();
      const { stub, calls } = labStub(owner, () => gate.promise);
      vi.stubGlobal('fetch', stub);
      const hook = await opened(owner);
      const invalidate = vi.spyOn(owner.queryClient, 'invalidateQueries');
      act(() => hook.result.current.setConsoleLine('finalize'));
      act(() => hook.result.current.submitConsole());
      await waitFor(() =>
        expect(calls.some((c) => c.url.includes('/commands/'))).toBe(true),
      );
      const putsBefore = calls.filter((c) => c.method === 'PUT').length;
      act(() => (how === 'suspend' ? owner.fence.suspend() : owner.fence.retire()));
      if (how === 'suspend') {
        // Same-tag resume gives a new activation; the old completion stays stale.
        expect(owner.fence.resumeSame(owner.capture.ref.tag)).toBe(true);
      }
      gate.resolve(
        markedResponse(owner.capture.ref.tag, {
          body: { kind: 'finalize', replayCommand: 'pnpm replay --secret' },
        }),
      );
      await act(async () => {
        await flush(30);
      });
      // Retired: unmounted, last committed state unchanged. Suspended+resumed:
      // remounted fresh, so the old completion cannot have leaked into it.
      expect(hook.result.current.replayCommand).toBeNull();
      expect(hook.result.current.status).toBe(
        how === 'retire' ? 'opened activity-clock-wait-eighty@1' : null,
      );
      expect(invalidate).not.toHaveBeenCalled();
      // No follow-up operation: PUT count unchanged (open + command only).
      expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(putsBefore);
      expect(calls.some((c) => c.url.includes('/replay/'))).toBe(false);
    },
  );

  it('does not issue open/command/replay once the owner is inactive', async () => {
    const owner = makeBoundOwner();
    const { stub, calls } = labStub(owner, async () =>
      markedResponse(owner.capture.ref.tag, { body: { kind: 'x' } }),
    );
    vi.stubGlobal('fetch', stub);
    const hook = await opened(owner);
    const stale = hook.result.current; // stale closures from the old activation
    act(() => owner.fence.suspend());
    const before = calls.length;
    act(() => stale.open());
    act(() => stale.submitConsole());
    act(() => stale.replay());
    await act(async () => {
      await flush(20);
    });
    expect(calls.length).toBe(before);
  });
});

describe('useChamberPlay owner fencing', () => {
  const waiting = {
    dueAt: null,
    canControl: true,
    controlRevision: 2,
    remainingMs: null,
    gameDurationMs: 1000,
  };

  function playStub(
    owner: ReturnType<typeof makeBoundOwner>,
    put: (call: FetchCall, index: number) => Response | Promise<Response>,
    get?: (call: FetchCall) => Response | Promise<Response>,
  ) {
    const tag = owner.capture.ref.tag;
    return makeFetchStub((call, index) => {
      if (call.url.includes('/chamber-tools/stories/')) {
        return markedResponse(tag, { status: 404, body: { code: 'not_found' } });
      }
      if (call.method === 'PUT') return put(call, index);
      return get
        ? get(call)
        : markedResponse(tag, { body: makeStorySnapshot({ revision: 9, viewVersion: 9, waiting }) });
    });
  }

  function mount(
    owner: ReturnType<typeof makeBoundOwner>,
    story: ReturnType<typeof makeStorySnapshot> | null,
  ) {
    return renderHook(
      () => useChamberPlay({ initial: story, initialId: null }),
      { wrapper: wrapperFor(owner) },
    );
  }

  const putCalls = (calls: FetchCall[]) => calls.filter((c) => c.method === 'PUT');

  beforeEach(() => {
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
  });

  it('control: captures before the first await; 409 recovery GET reuses the capture and accepts the snapshot', async () => {
    const owner = makeBoundOwner();
    const tag = owner.capture.ref.tag;
    const { stub, calls } = playStub(owner, () =>
      markedResponse(tag, { status: 409, body: { code: 'conflict' } }),
    );
    vi.stubGlobal('fetch', stub);
    const hook = mount(owner, makeStorySnapshot({ waiting }));
    await act(async () => {
      await hook.result.current.control('pause');
    });
    const put = calls.findIndex((c) => c.method === 'PUT');
    expect(calls[put]?.url).toBe(
      `${WEB_V1_PREFIX}/stories/${storyId}/controls/${calls[put]!.url.split('/').pop()}`,
    );
    const recovery = calls.slice(put + 1).find((c) => c.url.endsWith(`/stories/${storyId}`));
    expect(recovery?.ownerHeader).toBe(tag);
    expect(hook.result.current.story?.revision).toBe(9);
    expect(hook.result.current.error).toMatch(/wait changed/);
    expect(hook.result.current.controlOperation.current).toBeNull();
  });

  it('control: stale completion after suspend has no snapshot/error effect and no recovery GET (even after same-tag resume)', async () => {
    const owner = makeBoundOwner();
    const tag = owner.capture.ref.tag;
    const gate = deferred<Response>();
    const { stub, calls } = playStub(owner, () => gate.promise as unknown as Response);
    vi.stubGlobal('fetch', stub);
    const hook = mount(owner, makeStorySnapshot({ waiting }));
    let run!: Promise<void>;
    act(() => {
      run = hook.result.current.control('pause');
    });
    await waitFor(() => expect(putCalls(calls)).toHaveLength(1));
    // The inspector may re-read on a new activation; only story operations count.
    const storyOps = () => calls.filter((c) => !c.url.includes('/chamber-tools/'));
    const before = storyOps().length;
    act(() => owner.fence.suspend());
    owner.fence.resumeSame(tag);
    gate.resolve(markedResponse(tag, { status: 409, body: { code: 'conflict' } }));
    await act(async () => {
      await run;
      await flush(20);
    });
    expect(hook.result.current.error).toBe('');
    expect(hook.result.current.story?.revision).toBe(3);
    expect(storyOps().length).toBe(before);
  });

  it('control retry: same frozen operation keeps its capture while current and rebinds only when stale', async () => {
    const owner = makeBoundOwner();
    const tag = owner.capture.ref.tag;
    let failing = true;
    const { stub, calls } = playStub(owner, () =>
      failing
        ? markedResponse(tag, { status: 422, body: { code: 'no' } })
        : markedResponse(tag, { body: makeStorySnapshot({ revision: 5, viewVersion: 5, waiting }) }),
    );
    vi.stubGlobal('fetch', stub);
    const hook = mount(owner, makeStorySnapshot({ waiting }));
    await act(async () => {
      await hook.result.current.control('pause');
    });
    const frozen = hook.result.current.controlOperation.current!;
    expect(frozen).not.toBeNull();
    const first = frozen.capture;
    await act(async () => {
      await hook.result.current.control();
    });
    expect(hook.result.current.controlOperation.current!.capture).toBe(first);
    act(() => owner.fence.suspend());
    owner.fence.resumeSame(tag);
    failing = false;
    await act(async () => {
      await hook.result.current.control();
    });
    const puts = putCalls(calls);
    expect(puts).toHaveLength(3);
    // Same operation id on every retry (frozen identity preserved).
    expect(new Set(puts.map((c) => c.url)).size).toBe(1);
    expect(hook.result.current.story?.revision).toBe(5);
    expect(hook.result.current.controlOperation.current).toBeNull();
  });

  it('respond: stale completion after retire leaves story and error untouched', async () => {
    const owner = makeBoundOwner();
    const tag = owner.capture.ref.tag;
    const gate = deferred<Response>();
    const { stub, calls } = playStub(owner, () => gate.promise as unknown as Response);
    vi.stubGlobal('fetch', stub);
    const hook = mount(owner, makeStorySnapshot());
    let run!: Promise<void>;
    act(() => {
      run = hook.result.current.respond('walk');
    });
    await waitFor(() => expect(putCalls(calls)).toHaveLength(1));
    expect(putCalls(calls)[0]?.ownerHeader).toBe(tag);
    act(() => owner.fence.retire());
    gate.resolve(markedResponse(tag, { body: makeStorySnapshot({ revision: 8, viewVersion: 8 }) }));
    await act(async () => {
      await run;
      await flush(20);
    });
    expect(hook.result.current.error).toBe('');
    expect(hook.result.current.story?.revision).toBe(3);
  });

  it('start: inactive owner never writes history or fetches; a late completion does not set story/error', async () => {
    const owner = makeBoundOwner();
    const tag = owner.capture.ref.tag;
    const replace = vi.spyOn(window.history, 'replaceState');
    const gate = deferred<Response>();
    const { stub, calls } = playStub(owner, () => gate.promise as unknown as Response);
    vi.stubGlobal('fetch', stub);
    const hook = mount(owner, null);

    // Active: captured, history written once, PUT dispatched with owner header.
    let run!: Promise<void>;
    act(() => {
      run = hook.result.current.start();
    });
    await waitFor(() => expect(putCalls(calls)).toHaveLength(1));
    expect(replace).toHaveBeenCalledTimes(1);
    expect(putCalls(calls)[0]?.url).toMatch(/\/stories\/.+\/chamber$/);
    act(() => owner.fence.suspend());
    gate.resolve(markedResponse(tag, { body: makeStorySnapshot() }));
    await act(async () => {
      await run;
      await flush(20);
    });
    expect(hook.result.current.story).toBeNull();
    expect(hook.result.current.error).toBe('');

    // Inactive: no further history write, no fetch.
    const calls0 = calls.length;
    await act(async () => {
      await hook.result.current.start();
    });
    expect(replace).toHaveBeenCalledTimes(1);
    expect(calls.length).toBe(calls0);
  });

  it('poll stops when the owner becomes inactive', async () => {
    vi.useFakeTimers();
    const owner = makeBoundOwner();
    const { stub, calls } = playStub(owner, () => markedResponse(null));
    vi.stubGlobal('fetch', stub);
    mount(owner, makeStorySnapshot({ waiting }));
    const storyGets = () =>
      calls.filter((c) => c.method === 'GET' && c.url === `${WEB_V1_PREFIX}/stories/${storyId}`).length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(storyGets()).toBe(1);
    act(() => owner.fence.suspend());
    const after = storyGets();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(storyGets()).toBe(after);
  });
});
