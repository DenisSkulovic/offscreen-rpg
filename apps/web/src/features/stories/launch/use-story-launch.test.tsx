import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { StoryLaunchStatus } from '@offscreen/story-interface/story-launch';
import {
  loadLaunchPointer,
  saveLaunchPointer,
  type LaunchPointer,
} from '@/src/shared/api/story-launch-intent-store';
import { OwnerFenceContext, type OwnerFence } from '@/src/shared/api/web-owner';
import {
  deferred,
  flush,
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
  playerRef,
  type FetchCall,
} from '@/src/test/web-owner-fixture';
import { useStoryLaunch } from './use-story-launch';

const viewerId = 'viewer-launch-hook';
const requestHash = 'c'.repeat(64);

let owner = makeBoundOwner(playerRef('a'));

function wrapperFor(fence: OwnerFence) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(OwnerFenceContext.Provider, { value: fence }, children);
  };
}

const opId = (call: FetchCall) => call.url.split('/').pop() as string;
const json = (body: unknown, status = 200) =>
  markedResponse(owner.capture.ref.tag, { status, body });

function useLaunch() {
  return renderHook(() => useStoryLaunch(viewerId), {
    wrapper: wrapperFor(owner.fence),
  });
}

function pointerOf(operationId: string): LaunchPointer {
  return { version: 1, viewerId, operationId, requestHash, createdAt: Date.now() };
}

beforeEach(() => {
  sessionStorage.clear();
  owner = makeBoundOwner(playerRef('a'));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

function statusBase(
  operationId: string,
): Pick<
  StoryLaunchStatus,
  'operationId' | 'requestHash' | 'createdAt' | 'updatedAt'
> {
  const iso = new Date().toISOString();
  return {
    operationId,
    requestHash,
    createdAt: iso,
    updatedAt: iso,
  };
}

function pendingStatus(operationId: string): StoryLaunchStatus {
  return { ...statusBase(operationId), state: 'pending' };
}

function readyStatus(operationId: string, storyId: string): StoryLaunchStatus {
  return {
    ...statusBase(operationId),
    state: 'ready',
    storyId,
    sceneSequence: 1,
  };
}

function failedStatus(operationId: string): StoryLaunchStatus {
  return {
    ...statusBase(operationId),
    state: 'failed',
    reason: 'rejected',
  };
}

function heldStatus(operationId: string): StoryLaunchStatus {
  return {
    ...statusBase(operationId),
    state: 'held',
    reason: 'policy',
  };
}

function uncertainStatus(operationId: string): StoryLaunchStatus {
  return {
    ...statusBase(operationId),
    state: 'uncertain',
    explanation: 'The launch outcome could not be confirmed yet.',
  };
}

describe('useStoryLaunch', () => {
  it('same operation is reused when the PUT response is lost', async () => {
    const { stub, calls } = makeFetchStub((call) => {
      // Marked 202 without a receipt: the PUT outcome is unknown, recover by GET.
      if (call.method === 'PUT') return json({}, 202);
      return json(pendingStatus(opId(call)));
    });
    vi.stubGlobal('fetch', stub);

    const { result } = useLaunch();
    await act(async () => {
      await result.current.beginLaunch({ prompt: 'Begin in Seyda Neen.' });
    });

    await waitFor(() => expect(result.current.phase.kind).toBe('polling'));
    const puts = calls.filter((c) => c.method === 'PUT');
    expect(puts).toHaveLength(1);
    const gets = calls.filter((c) => c.method === 'GET');
    expect(gets.length).toBeGreaterThan(0);
    const [put] = puts;
    if (!put) throw new Error('expected one PUT');
    expect(new Set(gets.map(opId))).toEqual(new Set([opId(put)]));
    expect(calls.every((c) => c.ownerHeader === owner.capture.ref.tag)).toBe(true);
  });

  it('network loss suspends the owner and never resends the PUT (negative)', async () => {
    const { stub, calls } = makeFetchStub((call) => {
      if (call.method === 'PUT') throw new TypeError('lost');
      return json(pendingStatus(opId(call)));
    });
    vi.stubGlobal('fetch', stub);

    const { result } = useLaunch();
    await act(async () => {
      await result.current.beginLaunch({ prompt: 'Begin in Seyda Neen.' });
    });
    await flush();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
    expect(result.current.phase.kind).not.toBe('ready');
    expect(sessionStorage.length).toBe(1);
  });

  it('404 after reload is needs-input and does not PUT', async () => {
    const operationId = crypto.randomUUID();
    saveLaunchPointer(owner.capture, pointerOf(operationId));
    const { stub, calls } = makeFetchStub(() => json(null, 404));
    vi.stubGlobal('fetch', stub);

    const { result } = useLaunch();

    await waitFor(() => expect(result.current.phase.kind).toBe('needs-input'));
    expect(result.current.phase).toMatchObject({
      message:
        'This launch was not submitted. Enter the prompt again. Nothing was started.',
    });
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('failed status does not navigate', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const { stub } = makeFetchStub((call) => json(failedStatus(opId(call))));
    vi.stubGlobal('fetch', stub);

    const { result } = useLaunch();
    await act(async () => {
      await result.current.beginLaunch({ prompt: 'A doomed kwama farmer.' });
    });

    await waitFor(() => expect(result.current.phase.kind).toBe('attention'));
    expect(assign).not.toHaveBeenCalled();
  });

  it('ready navigates to the validated story', async () => {
    const storyId = crypto.randomUUID();
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const { stub } = makeFetchStub((call) => json(readyStatus(opId(call), storyId)));
    vi.stubGlobal('fetch', stub);

    const { result } = useLaunch();
    await act(async () => {
      await result.current.beginLaunch({ prompt: 'Meet the god Vivec.' });
    });

    await waitFor(() => expect(result.current.phase.kind).toBe('ready'));
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(`/play/${storyId}`);
  });

  it('malformed status is rejected', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const { stub } = makeFetchStub((call) =>
      call.method === 'PUT' ? json({ state: 'ready' }) : json({ state: 'pending' }),
    );
    vi.stubGlobal('fetch', stub);

    const { result } = useLaunch();
    await act(async () => {
      await result.current.beginLaunch({ prompt: 'Walk the Ashlands.' });
    });

    await waitFor(() => expect(result.current.phase.kind).toBe('rejected'));
    expect(result.current.phase).toMatchObject({
      message: 'The server status could not be read.',
    });
    expect(assign).not.toHaveBeenCalled();
  });

  it('held and uncertain do not resubmit', async () => {
    const operationId = crypto.randomUUID();
    const { stub, calls } = makeFetchStub((call) =>
      call.method === 'PUT'
        ? json(heldStatus(operationId))
        : json(uncertainStatus(operationId)),
    );
    vi.stubGlobal('fetch', stub);

    const { result } = useLaunch();
    await act(async () => {
      await result.current.beginLaunch({ prompt: 'Temple politics in Vvardenfell.' });
    });

    await waitFor(() => expect(result.current.phase.kind).toBe('attention'));
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);

    await act(async () => {
      await result.current.refreshStatus();
    });
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
  });

  it('empty prompt is rejected', async () => {
    const { stub, calls } = makeFetchStub(() => json({}));
    vi.stubGlobal('fetch', stub);

    const { result } = useLaunch();
    await act(async () => {
      await result.current.beginLaunch({ prompt: '   ' });
    });

    expect(result.current.phase.kind).toBe('rejected');
    expect(calls).toHaveLength(0);
  });

  it('oversize prompt is rejected', async () => {
    const { stub, calls } = makeFetchStub(() => json({}));
    vi.stubGlobal('fetch', stub);

    const { result } = useLaunch();
    await act(async () => {
      await result.current.beginLaunch({ prompt: 'x'.repeat(24001) });
    });

    expect(result.current.phase.kind).toBe('rejected');
    expect(calls).toHaveLength(0);
  });

  it('ignores cross-viewer pointer and does not fetch', async () => {
    sessionStorage.setItem(
      `offscreen:story-launch-pointer:v1:${viewerId}`,
      JSON.stringify({
        version: 1,
        viewerId: 'someone-else',
        operationId: crypto.randomUUID(),
        createdAt: Date.now(),
      }),
    );
    const { stub, calls } = makeFetchStub(() => json({}));
    vi.stubGlobal('fetch', stub);

    const { result } = useLaunch();

    await waitFor(() => expect(result.current.phase.kind).toBe('idle'));
    expect(calls).toHaveLength(0);
  });

  it('delayed hash after account switch: no dispatch, no pointer save, no state (negative)', async () => {
    const { stub, calls } = makeFetchStub(() => json({}));
    vi.stubGlobal('fetch', stub);
    const gate = deferred<ArrayBuffer>();
    const real = crypto.subtle.digest.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(() => gate.promise);

    const { result } = useLaunch();
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.beginLaunch({ prompt: 'Switch while hashing.' });
    });
    await flush();
    owner.fence.retire();
    gate.resolve(await real('SHA-256', new Uint8Array([1])));
    await act(async () => {
      await pending;
    });

    expect(calls).toHaveLength(0);
    expect(sessionStorage.length).toBe(0);
    expect(result.current.phase.kind).not.toBe('submitting');
  });

  it('old response cannot clear a replacement pointer or navigate (negative)', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const gate = deferred<Response>();
    const { stub, calls } = makeFetchStub(() => gate.promise);
    vi.stubGlobal('fetch', stub);

    const { result } = useLaunch();
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.beginLaunch({ prompt: 'Old owner launch.' });
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    const [firstCall] = calls;
    if (!firstCall) throw new Error('expected one call');
    const oldOp = opId(firstCall);

    // Account switch: old fence ends; a replacement owner stores its own pointer.
    owner.fence.retire();
    const replacement = makeBoundOwner(playerRef('c'));
    const replacementPointer = pointerOf(crypto.randomUUID());
    saveLaunchPointer(replacement.capture, replacementPointer);

    gate.resolve(markedResponse(owner.capture.ref.tag, { body: readyStatus(oldOp, crypto.randomUUID()) }));
    await act(async () => {
      await pending;
    });

    expect(assign).not.toHaveBeenCalled();
    expect(result.current.phase.kind).not.toBe('ready');
    expect(await loadLaunchPointer(replacement.capture, viewerId)).toEqual(replacementPointer);
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
  });

  it('recovery is GET-only: never auto-resends, even for an uncertain receipt (negative)', async () => {
    const operationId = crypto.randomUUID();
    saveLaunchPointer(owner.capture, pointerOf(operationId));
    const { stub, calls } = makeFetchStub(() => json(uncertainStatus(operationId)));
    vi.stubGlobal('fetch', stub);

    const { result } = useLaunch();
    await waitFor(() => expect(result.current.phase.kind).toBe('attention'));
    await flush();
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
    expect(JSON.stringify(Object.entries(sessionStorage))).not.toMatch(/v1\.player/);
  });

  it('same viewer under a new owner recovers only by explicit refresh, GET-only (negative)', async () => {
    const operationId = crypto.randomUUID();
    saveLaunchPointer(owner.capture, pointerOf(operationId));
    owner.fence.retire();
    const next = makeBoundOwner(playerRef('d'));
    const { stub, calls } = makeFetchStub((call) =>
      markedResponse(next.capture.ref.tag, { body: uncertainStatus(opId(call)) }),
    );
    vi.stubGlobal('fetch', stub);

    const { result } = renderHook(() => useStoryLaunch(viewerId), {
      wrapper: wrapperFor(next.fence),
    });
    // Mount-time recovery is receipt GET only; no PUT is ever issued.
    await waitFor(() => expect(result.current.phase.kind).toBe('attention'));
    await act(async () => {
      await result.current.refreshStatus();
    });
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.method === 'GET' && c.ownerHeader === next.capture.ref.tag)).toBe(true);
  });
});
