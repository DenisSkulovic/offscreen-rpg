import { StrictMode, createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  canonicalStoryLaunchRequestJson,
  type StoryLaunchStatus,
} from '@offscreen/story-interface/story-launch';
import {
  hashStoryLaunchRequest,
  type LaunchPointer,
} from '@/src/shared/api/story-launch-intent-store';
import { OwnerFenceContext, type OwnerFence } from '@/src/shared/api/web-owner';
import { WEB_V1_OWNER_HEADER } from '@/src/shared/api/web-transport';
import {
  deferred,
  flush,
  makeBoundOwner,
  markedResponse,
  playerRef,
} from '@/src/test/web-owner-fixture';
import { LEGACY_PROMPT_MESSAGE, useStoryLaunch } from './use-story-launch';

const viewerId = 'viewer-launch-hook';
const storageKey = `offscreen:story-launch-pointer:v1:${viewerId}`;
const hashA = 'c'.repeat(64);
const hashB = 'd'.repeat(64);

let owner = makeBoundOwner(playerRef('a'));

type Call = {
  method: string;
  url: string;
  body: string | null;
  ownerHeader: string | null;
  id: string;
};

function wrapperFor(fence: OwnerFence, strict = false) {
  return function Wrapper({ children }: { children: ReactNode }) {
    const provider = createElement(
      OwnerFenceContext.Provider,
      { value: fence },
      children,
    );
    return strict ? createElement(StrictMode, null, provider) : provider;
  };
}

function useLaunch(strict = false) {
  return renderHook(() => useStoryLaunch(viewerId), {
    wrapper: wrapperFor(owner.fence, strict),
  });
}

/** Records every request (method, URL, exact body) and answers through `respond`. */
function stubFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const stub = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const call: Call = {
      method: init?.method ?? 'GET',
      url,
      body: typeof init?.body === 'string' ? init.body : null,
      ownerHeader: new Headers(init?.headers).get(WEB_V1_OWNER_HEADER),
      id: url.split('/').pop() as string,
    };
    calls.push(call);
    try {
      return Promise.resolve(respond(call));
    } catch (error) {
      return Promise.reject(error);
    }
  };
  vi.stubGlobal('fetch', stub as typeof fetch);
  return calls;
}

const json = (body: unknown, status = 200) =>
  markedResponse(owner.capture.ref.tag, { status, body });
const puts = (calls: Call[]) => calls.filter((c) => c.method === 'PUT');
const gets = (calls: Call[]) => calls.filter((c) => c.method === 'GET');

function storedPointer(): LaunchPointer {
  return JSON.parse(sessionStorage.getItem(storageKey) as string);
}

function seedPointer(
  operationId: string,
  extra: Partial<LaunchPointer> = {},
): LaunchPointer {
  const pointer: LaunchPointer = {
    version: 1,
    viewerId,
    operationId,
    requestHash: hashA,
    createdAt: Date.now(),
    ...extra,
  };
  sessionStorage.setItem(storageKey, JSON.stringify(pointer));
  return pointer;
}

function statusOf(
  operationId: string,
  rest: Record<string, unknown>,
  requestHash = hashA,
): StoryLaunchStatus {
  const iso = new Date().toISOString();
  return {
    operationId,
    requestHash,
    createdAt: iso,
    updatedAt: iso,
    ...rest,
  } as StoryLaunchStatus;
}

const pending = (id: string, hash = hashA) =>
  statusOf(id, { state: 'pending' }, hash);
const ready = (id: string, storyId: string, hash = hashA) =>
  statusOf(id, { state: 'ready', storyId, sceneSequence: 1 }, hash);

beforeEach(() => {
  sessionStorage.clear();
  owner = makeBoundOwner(playerRef('a'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe('useStoryLaunch', () => {
  it('settles to idle with verified absence and no request', async () => {
    const calls = stubFetch(() => json({}));
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.phase.kind).toBe('idle'));
    expect(result.current.canSubmit).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('unavailable storage shows an unresolved lock, never idle', async () => {
    const calls = stubFetch(() => json({}));
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {},
      removeItem: () => {},
    });
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.phase.kind).toBe('unresolved'));
    expect(result.current.canSubmit).toBe(false);
    await act(async () => {
      await result.current.beginLaunch({ prompt: 'Nope.' });
    });
    expect(calls).toHaveLength(0);
  });

  it('StrictMode never submits and does not resurrect a status', async () => {
    const calls = stubFetch(() => json({}));
    const { result } = useLaunch(true);
    await waitFor(() => expect(result.current.phase.kind).toBe('idle'));
    await flush();
    expect(calls).toHaveLength(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('rapid custom and preset clicks send exactly one PUT with the frozen body and exact hash', async () => {
    const calls = stubFetch((call) =>
      call.method === 'PUT'
        ? json({}, 202)
        : json(pending(call.id, storedPointer().requestHash)),
    );
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.canSubmit).toBe(true));
    await act(async () => {
      await Promise.all([
        result.current.beginLaunch({ prompt: 'Begin in Seyda Neen.' }),
        result.current.beginLaunch({
          prompt: '',
          preset: { presetId: 'seyda-neen', presetRootHash: 'b'.repeat(64) },
        }),
      ]);
    });
    expect(puts(calls)).toHaveLength(1);
    const [put] = puts(calls);
    if (!put?.body) throw new Error('expected one PUT body');
    const body = JSON.parse(put.body);
    expect(body.source).toEqual({ kind: 'prompt', prompt: 'Begin in Seyda Neen.' });
    expect(put.id).toBe(body.operationId);
    expect(put.url).toBe(`/api/web/v1/stories/launch/${body.operationId}`);
    const pointer = storedPointer();
    expect(pointer.operationId).toBe(body.operationId);
    expect(pointer.requestHash).toBe(await hashStoryLaunchRequest(body));
    expect(pointer.requestHash).toBe(
      await hashStoryLaunchRequest(JSON.parse(canonicalStoryLaunchRequestJson(body))),
    );
  });

  it('202 causes exactly one GET; transport loss keeps the pointer; neither resends the PUT', async () => {
    for (const mode of ['202', 'throw'] as const) {
      sessionStorage.clear();
      owner = makeBoundOwner(playerRef('a'));
      const calls = stubFetch((call) => {
        if (call.method === 'PUT') {
          if (mode === 'throw') throw new TypeError('lost');
          return json({}, 202);
        }
        return json(pending(call.id, storedPointer().requestHash));
      });
      const { result, unmount } = useLaunch();
      await waitFor(() => expect(result.current.canSubmit).toBe(true));
      await act(async () => {
        await result.current.beginLaunch({ prompt: 'Begin.' });
      });
      expect(puts(calls)).toHaveLength(1);
      expect(sessionStorage.length).toBe(1);
      expect(result.current.canSubmit).toBe(false);
      if (mode === '202') {
        expect(gets(calls)).toHaveLength(1);
        expect(gets(calls)[0]?.id).toBe(puts(calls)[0]?.id);
        expect(result.current.phase.kind).toBe('polling');
      } else {
        // Transport loss suspends the owner: the pointer stays, nothing is resent.
        expect(gets(calls).length).toBeLessThanOrEqual(1);
        expect(result.current.phase.kind).not.toBe('ready');
      }
      unmount();
      vi.unstubAllGlobals();
    }
  });

  it('invalid 24001-character prompt dispatches nothing and stores nothing', async () => {
    const calls = stubFetch(() => json({}));
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.canSubmit).toBe(true));
    await act(async () => {
      await result.current.beginLaunch({ prompt: 'x'.repeat(24001) });
    });
    expect(result.current.phase).toMatchObject({ kind: 'rejected' });
    expect(result.current.canSubmit).toBe(true);
    expect(calls).toHaveLength(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('15000 and 24000 character prompts are sent unchanged', async () => {
    for (const length of [15000, 24000]) {
      sessionStorage.clear();
      owner = makeBoundOwner(playerRef('a'));
      const prompt = `${'é'.repeat(length - 1)}!`;
      const calls = stubFetch(() => json({}, 202));
      const { result, unmount } = useLaunch();
      await waitFor(() => expect(result.current.canSubmit).toBe(true));
      await act(async () => {
        await result.current.beginLaunch({ prompt });
      });
      const [put] = puts(calls);
      expect(JSON.parse(put?.body ?? '{}').source.prompt).toBe(prompt);
      expect(puts(calls)).toHaveLength(1);
      unmount();
      vi.unstubAllGlobals();
    }
  });

  it('a slot occupied after the check fails reservation: no PUT, occupant untouched', async () => {
    const calls = stubFetch(() => json({}));
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.canSubmit).toBe(true));
    const occupant = seedPointer(crypto.randomUUID());
    const raw = sessionStorage.getItem(storageKey);
    await act(async () => {
      await result.current.beginLaunch({ prompt: 'Second tab.' });
    });
    expect(calls).toHaveLength(0);
    expect(sessionStorage.getItem(storageKey)).toBe(raw);
    expect(storedPointer().operationId).toBe(occupant.operationId);
    expect(result.current.phase.kind).toBe('unresolved');
    expect(result.current.canSubmit).toBe(false);
  });

  it('an expired pointer is replaced exactly once by a new reservation', async () => {
    const calls = stubFetch(() => json({}, 202));
    const old = seedPointer(crypto.randomUUID(), {
      createdAt: Date.now() - 25 * 60 * 60 * 1000,
    });
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.phase.kind).toBe('idle'));
    expect(calls).toHaveLength(0);
    await act(async () => {
      await result.current.beginLaunch({ prompt: 'Fresh start.' });
    });
    expect(puts(calls)).toHaveLength(1);
    expect(storedPointer().operationId).not.toBe(old.operationId);
    expect(storedPointer().operationId).toBe(puts(calls)[0]?.id);
  });

  it('direct legacy 400 then a missing GET stays locked with the fixed explanation and no resend', async () => {
    const calls = stubFetch((call) =>
      call.method === 'PUT'
        ? json({ code: 'invalid', reason: 'legacy_opening_prompt_unsupported' }, 400)
        : json(null, 404),
    );
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.canSubmit).toBe(true));
    await act(async () => {
      await result.current.beginLaunch({ prompt: 'Legacy refused.' });
    });
    expect(result.current.phase).toEqual({
      kind: 'refused',
      message: LEGACY_PROMPT_MESSAGE,
    });
    expect(puts(calls)).toHaveLength(1);
    expect(gets(calls)).toHaveLength(1);
    expect(sessionStorage.length).toBe(1);
    expect(result.current.canSubmit).toBe(false);
    await act(async () => {
      await result.current.beginLaunch({ prompt: 'Legacy refused.' });
    });
    expect(puts(calls)).toHaveLength(1);
    expect(sessionStorage.length).toBe(1);
  });

  it('a recovered pointer with GET 404 is unconfirmed: locked, retained, no PUT, no poll', async () => {
    const id = crypto.randomUUID();
    const pointer = seedPointer(id);
    const raw = sessionStorage.getItem(storageKey);
    const calls = stubFetch(() => json(null, 404));
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.phase.kind).toBe('unconfirmed'));
    expect(result.current.canSubmit).toBe(false);
    expect(sessionStorage.getItem(storageKey)).toBe(raw);
    expect(storedPointer()).toEqual(pointer);
    expect(puts(calls)).toHaveLength(0);
    expect(gets(calls)).toHaveLength(1);
  });

  it('wrong operation id or wrong hash is ignored; a hashless pointer matches by id', async () => {
    const id = crypto.randomUUID();
    for (const wrong of [
      pending(crypto.randomUUID()),
      pending(id, hashB),
    ]) {
      sessionStorage.clear();
      seedPointer(id);
      stubFetch(() => json(wrong));
      const { result, unmount } = useLaunch();
      await waitFor(() => expect(result.current.phase.kind).toBe('unresolved'));
      expect(result.current.canSubmit).toBe(false);
      unmount();
      vi.unstubAllGlobals();
    }
    sessionStorage.clear();
    sessionStorage.setItem(
      storageKey,
      JSON.stringify({ version: 1, viewerId, operationId: id, createdAt: Date.now() }),
    );
    stubFetch(() => json(pending(id, hashB)));
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.phase.kind).toBe('polling'));
  });

  it('polls on the visible 2s interval in a single flight only', async () => {
    const id = crypto.randomUUID();
    seedPointer(id);
    const ticks: Array<() => void> = [];
    const realSetInterval = window.setInterval.bind(window);
    vi.spyOn(window, 'setInterval').mockImplementation(((
      fn: () => void,
      ms?: number,
    ) => {
      if (ms === 2000) {
        ticks.push(fn);
        return 0;
      }
      return realSetInterval(fn, ms);
    }) as typeof window.setInterval);
    const hang = deferred<Response>();
    const calls = stubFetch((call) => {
      const n = gets(calls).length;
      return n <= 1 ? json(pending(call.id)) : hang.promise;
    });
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.phase.kind).toBe('polling'));
    expect(gets(calls)).toHaveLength(1);
    expect(ticks).toHaveLength(1);
    await act(async () => {
      ticks[0]!();
    });
    expect(gets(calls)).toHaveLength(2);
    await act(async () => {
      ticks[0]!();
      ticks[0]!();
      ticks[0]!();
    });
    expect(gets(calls)).toHaveLength(2);
    expect(puts(calls)).toHaveLength(0);
  });

  it('held, failed and uncertain need an explicit Check and never replay', async () => {
    for (const rest of [
      { state: 'held', reason: 'policy' },
      { state: 'failed', reason: 'rejected' },
      { state: 'uncertain', explanation: 'Not confirmed yet.' },
    ]) {
      sessionStorage.clear();
      const id = crypto.randomUUID();
      seedPointer(id);
      const calls = stubFetch(() => json(statusOf(id, rest)));
      const { result, unmount } = useLaunch();
      await waitFor(() => expect(result.current.phase.kind).toBe('attention'));
      await flush();
      expect(gets(calls)).toHaveLength(1);
      await act(async () => {
        await result.current.refreshStatus();
      });
      expect(gets(calls)).toHaveLength(2);
      expect(puts(calls)).toHaveLength(0);
      expect(sessionStorage.length).toBe(1);
      unmount();
      vi.unstubAllGlobals();
    }
  });

  it('ready never navigates by itself; only the exact acknowledgement removes the pointer', async () => {
    const id = crypto.randomUUID();
    const storyId = crypto.randomUUID();
    const pointer = seedPointer(id);
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    stubFetch(() => json(ready(id, storyId)));
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.phase.kind).toBe('ready'));
    expect(result.current.phase).toMatchObject({ href: `/play/${storyId}` });
    expect(assign).not.toHaveBeenCalled();
    expect(storedPointer()).toEqual(pointer);

    // A replacement pointer is never removed by a stale acknowledgement.
    const replacement = seedPointer(crypto.randomUUID());
    const raw = sessionStorage.getItem(storageKey);
    let acknowledged = true;
    act(() => {
      acknowledged = result.current.acknowledgeReady();
    });
    expect(acknowledged).toBe(false);
    expect(sessionStorage.getItem(storageKey)).toBe(raw);
    expect(storedPointer().operationId).toBe(replacement.operationId);
    expect(result.current.phase.kind).toBe('ready');

    sessionStorage.setItem(storageKey, JSON.stringify(pointer));
    act(() => {
      acknowledged = result.current.acknowledgeReady();
    });
    expect(acknowledged).toBe(true);
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    expect(result.current.phase.kind).toBe('opened');
    expect(assign).not.toHaveBeenCalled();
  });

  it('createAnother needs an exact ready state and then returns to verified idle', async () => {
    const id = crypto.randomUUID();
    seedPointer(id);
    stubFetch(() => json(pending(id)));
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.phase.kind).toBe('polling'));
    let done = true;
    act(() => {
      done = result.current.createAnother();
    });
    expect(done).toBe(false);
    expect(sessionStorage.length).toBe(1);

    vi.unstubAllGlobals();
    stubFetch(() => json(ready(id, crypto.randomUUID())));
    await act(async () => {
      await result.current.refreshStatus();
    });
    await waitFor(() => expect(result.current.phase.kind).toBe('ready'));
    act(() => {
      done = result.current.createAnother();
    });
    expect(done).toBe(true);
    expect(sessionStorage.length).toBe(0);
    expect(result.current.phase.kind).toBe('idle');
    expect(result.current.canSubmit).toBe(true);
  });

  it('delayed digest after the owner ends: no dispatch and no pointer', async () => {
    const calls = stubFetch(() => json({}));
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.canSubmit).toBe(true));
    const gate = deferred<ArrayBuffer>();
    const real = crypto.subtle.digest.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(() => gate.promise);
    let started!: Promise<void>;
    act(() => {
      started = result.current.beginLaunch({ prompt: 'Switch while hashing.' });
    });
    await flush();
    owner.fence.retire();
    gate.resolve(await real('SHA-256', new Uint8Array([1])));
    await act(async () => {
      await started;
    });
    expect(calls).toHaveLength(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('an old response cannot apply status or clear a replacement pointer after the owner ends', async () => {
    const gate = deferred<Response>();
    const calls = stubFetch(() => gate.promise);
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.canSubmit).toBe(true));
    let started!: Promise<void>;
    act(() => {
      started = result.current.beginLaunch({ prompt: 'Old owner launch.' });
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    const oldId = calls[0]!.id;

    owner.fence.retire();
    const replacement = seedPointer(crypto.randomUUID());
    const raw = sessionStorage.getItem(storageKey);
    gate.resolve(
      markedResponse(owner.capture.ref.tag, {
        body: ready(oldId, crypto.randomUUID(), hashA),
      }),
    );
    await act(async () => {
      await started;
    });
    expect(result.current.phase.kind).not.toBe('ready');
    expect(sessionStorage.getItem(storageKey)).toBe(raw);
    expect(storedPointer().operationId).toBe(replacement.operationId);
    expect(puts(calls)).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });

  it('ignores a cross-viewer pointer and does not fetch', async () => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify({
        version: 1,
        viewerId: 'someone-else',
        operationId: crypto.randomUUID(),
        createdAt: Date.now(),
      }),
    );
    const calls = stubFetch(() => json({}));
    const { result } = useLaunch();
    await waitFor(() => expect(result.current.phase.kind).toBe('idle'));
    expect(calls).toHaveLength(0);
  });
});
