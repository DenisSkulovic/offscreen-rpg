import { InfiniteQueryObserver, onlineManager } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { startInputSchema } from '@offscreen/story-play/schemas';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accepted,
  id,
  OWNER_TAG,
  RECORD_KEY,
  refusal,
  storedRecord,
  story,
  ACCOUNT_TAG,
} from '../../test/fixtures/api';
import { renderScopedHook } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { storyListOptions } from '../queries';
import type { StartOutcome } from '../start.types';
import { useStart } from './use-start';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const playable = { state: 'playable', storyId: id(3) };
const request = { mode: 'live' as const, maximum: '1500000', prompt: 'Fish' };

let posts: unknown[] = [];
let reads: string[] = [];
beforeEach(() => {
  posts = [];
  reads = [];
});

/** Each POST is answered by the next of `answers`, the last one repeating. */
function onPost(...answers: (() => Response | Promise<Response>)[]) {
  server.use(
    http.post('*/api/stories', async ({ request: sent }) => {
      posts.push(await sent.json());
      const answer = answers[posts.length - 1] ?? answers.at(-1);
      return answer ? answer() : HttpResponse.error();
    }),
  );
}
function onRead(answer: (clientKey: string) => Response) {
  server.use(
    http.get('*/api/stories/starts/:clientKey', ({ params }) => {
      reads.push(String(params.clientKey));
      return answer(String(params.clientKey));
    }),
  );
}
const lost = () => HttpResponse.error();
const found = () => HttpResponse.json(playable);
const nothing = () => HttpResponse.json({ state: 'not_found' });

function rendered(scope?: AbortSignal, strict = false) {
  return renderScopedHook(
    () => useStart(OWNER_TAG, ACCOUNT_TAG),
    scope,
    strict,
  );
}
type Hook = ReturnType<typeof rendered>;
const lastOf = (hook: Hook) => hook.result.current.last;
const isBlocked = (hook: Hook) => hook.result.current.stored !== 'absent';

/** Waits until the last start is no longer being sent, and answers what became of it. */
/** Looks every 5 ms: a hook changes no document, so nothing else tells `waitFor` to look again. */
const soon = <T>(check: () => T): Promise<T> => waitFor(check, { interval: 5 });

async function settled(hook: Hook): Promise<StartOutcome> {
  return soon(() => {
    const outcome = lastOf(hook)?.outcome;
    if (outcome === undefined || outcome === 'sending') {
      throw new Error('not settled');
    }
    return outcome;
  });
}

async function started(hook: Hook = rendered()) {
  act(() => {
    hook.result.current.send(request);
  });
  await settled(hook);
  return hook;
}

async function sendAgain(hook: Hook, count: number) {
  act(() => {
    hook.result.current.sendAgain();
  });
  await soon(() => {
    expect(posts).toHaveLength(count);
  });
  await settled(hook);
}

/** Long enough for a start that should not happen to be recorded and sent. */
const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

const firstKey = () => startInputSchema.parse(posts[0]).clientKey;

describe('useStart', () => {
  it('STW-16 STW-17 STW-19 records first and sends one POST for two activations', async () => {
    let storedAtPost: string | null = null;
    onPost(() => {
      storedAtPost = storedRecord();
      return accepted();
    });
    const hook = rendered();
    act(() => {
      hook.result.current.send(request);
      hook.result.current.send(request);
    });
    expect(await settled(hook)).toEqual({ arrived: firstKey() });
    // A sent start stays sent: nothing more leaves before the screen navigates.
    act(() => {
      hook.result.current.send(request);
    });
    await settle();
    expect(posts).toHaveLength(1);
    expect(JSON.parse(String(storedAtPost))).toEqual(posts[0]);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(`/stories/starts/${firstKey()}`);
    expect(storedRecord()).toBeNull();
  });

  it('STW-88 an accepted start has arrived, and nothing is read to learn it', async () => {
    onPost(() => accepted({ state: 'being_started', storyId: id(3) }));
    // A second question that would fail: the answer to the start must be enough.
    onRead(lost);
    const hook = await started();
    expect(lastOf(hook)?.outcome).toEqual({ arrived: firstKey() });
    expect(reads).toHaveLength(0);
    expect(storedRecord()).toBeNull();
    expect(push).toHaveBeenCalledWith(`/stories/starts/${firstKey()}`);
  });

  it('STW-16 STW-20 reads the start by its client key once after a lost response and never resends', async () => {
    onPost(lost);
    onRead(lost);
    const hook = await started();
    expect(lastOf(hook)?.outcome).toBe('unknown');
    expect([posts.length, reads.length]).toEqual([1, 1]);
    expect(reads[0]).toBe(firstKey());
    expect(storedRecord()).not.toBeNull();
    expect(isBlocked(hook)).toBe(true);
    expect(push).not.toHaveBeenCalled();
  });

  it('STW-25 a read that is refused keeps the record: the start stays uncertain', async () => {
    onPost(lost);
    onRead(() => refusal(404, 'unknown_route'));
    const hook = await started();
    expect(lastOf(hook)?.outcome).toBe('unknown');
    expect(storedRecord()).not.toBeNull();
  });

  it('STW-20 moves to the start when the read finds what a lost response hid', async () => {
    onPost(lost);
    onRead(() => HttpResponse.json({ state: 'being_started', storyId: id(3) }));
    const hook = await started();
    expect(lastOf(hook)?.outcome).toEqual({ arrived: firstKey() });
    expect(push).toHaveBeenCalledTimes(1);
    expect(storedRecord()).toBeNull();
  });

  it('STW-19 STW-25 a read that finds nothing keeps the record while the lost start commits later', async () => {
    const committed = new Set<string>();
    onPost(lost);
    // The response is lost and the transaction commits only after the browser has read.
    onRead((clientKey) => {
      const answer = committed.has(clientKey)
        ? HttpResponse.json({ state: 'being_started', storyId: id(3) })
        : nothing();
      committed.add(clientKey);
      return answer;
    });
    const hook = await started();
    expect(lastOf(hook)?.outcome).toBe('not_found');
    expect(committed.size).toBe(1);
    expect(startInputSchema.parse(JSON.parse(String(storedRecord())))).toEqual(
      posts[0],
    );
    expect(isBlocked(hook)).toBe(true);
    act(() => {
      hook.result.current.send(request);
    });
    await settle();
    expect(posts).toHaveLength(1);
    expect(startInputSchema.parse(JSON.parse(String(storedRecord())))).toEqual(
      posts[0],
    );
    expect(push).not.toHaveBeenCalled();
  });

  it('STW-16 STW-25 a start that never arrived is sent again only by the participant, with the same key and request', async () => {
    onPost(lost, () => accepted());
    onRead(nothing);
    const hook = await started();
    expect([posts.length, reads.length]).toEqual([1, 1]);
    act(() => {
      hook.result.current.sendAgain();
      hook.result.current.sendAgain();
    });
    await soon(() => {
      expect(push).toHaveBeenCalledTimes(1);
    });
    expect(posts).toHaveLength(2);
    expect(posts[1]).toEqual(posts[0]);
    expect(lastOf(hook)?.resent).toBe(true);
    expect(push).toHaveBeenCalledWith(`/stories/starts/${firstKey()}`);
    expect(storedRecord()).toBeNull();
  });

  it('STW-16 STW-19 a reload during an uncertain start keeps its identity, and repeated sends never use another key', async () => {
    onPost(lost);
    onRead(lost);
    const before = await started();
    const kept = storedRecord();
    before.unmount();
    const hook = rendered();
    expect(storedRecord()).toBe(kept);
    expect(hook.result.current.stored).toEqual(posts[0]);
    expect(isBlocked(hook)).toBe(true);
    await sendAgain(hook, 2);
    await sendAgain(hook, 3);
    expect(new Set(posts.map((p) => JSON.stringify(p))).size).toBe(1);
    expect(storedRecord()).toBe(kept);
    expect(push).not.toHaveBeenCalled();
  });

  it('STW-21 STW-19 a refusal before admission of the same start sent again removes the record and names its reason', async () => {
    onPost(lost, () => refusal(409, 'maximum_changed', { maximum: '2000000' }));
    onRead(nothing);
    const hook = await started();
    await sendAgain(hook, 2);
    expect(posts[1]).toEqual(posts[0]);
    expect(storedRecord()).toBeNull();
    expect(lastOf(hook)?.outcome).toMatchObject({
      refused: 'maximum_changed',
      maximum: '2000000',
    });
    expect(lastOf(hook)?.mode).toBe('live');
  });

  it('STW-21 a start sent again and answered not found keeps its record and is read by its key', async () => {
    const missing = () => refusal(404, 'not_found');
    onPost(lost, missing);
    onRead(nothing);
    const hook = await started();
    await sendAgain(hook, 2);
    expect(lastOf(hook)?.outcome).toBe('not_found');
    expect(reads).toEqual([firstKey(), firstKey()]);
    expect(storedRecord()).not.toBeNull();
    expect(isBlocked(hook)).toBe(true);
  });

  it('STW-21 a first start answered not found started nothing', async () => {
    onPost(() => refusal(404, 'not_found'));
    const hook = await started();
    expect(lastOf(hook)?.outcome).toMatchObject({ refused: 'not_found' });
    expect(reads).toHaveLength(0);
    expect(storedRecord()).toBeNull();
  });

  it('STW-21 STW-14 a refusal before admission removes the record and another start may be sent', async () => {
    onPost(() => refusal(503, 'writing_paused'));
    const hook = await started();
    expect(lastOf(hook)?.outcome).toMatchObject({ refused: 'writing_paused' });
    expect(storedRecord()).toBeNull();
    expect(isBlocked(hook)).toBe(false);
    act(() => {
      hook.result.current.send(request);
    });
    await soon(() => {
      expect(posts).toHaveLength(2);
    });
  });

  it('STW-16 sends one POST for two activations under StrictMode', async () => {
    onPost(() => accepted());
    const hook = rendered(undefined, true);
    act(() => {
      hook.result.current.send(request);
      hook.result.current.send(request);
    });
    expect(await settled(hook)).toEqual({ arrived: firstKey() });
    expect(posts).toHaveLength(1);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('STW-17 sends nothing when the record cannot be written', async () => {
    onPost(() => accepted());
    const spy = vi
      .spyOn(window.sessionStorage, 'setItem')
      .mockImplementation(() => {
        throw new Error('full');
      });
    const hook = await started();
    spy.mockRestore();
    expect(lastOf(hook)?.outcome).toBe('storage_unavailable');
    expect(posts).toHaveLength(0);
  });

  it('STW-18 keeps an unreadable record and sends nothing', async () => {
    onPost(() => accepted());
    window.sessionStorage.setItem(RECORD_KEY, '{"nonsense":true}');
    const hook = rendered();
    expect(hook.result.current.stored).toBe('unreadable');
    act(() => {
      hook.result.current.send(request);
      hook.result.current.sendAgain();
    });
    await settle();
    expect(posts).toHaveLength(0);
    expect(storedRecord()).toBe('{"nonsense":true}');
  });

  it('STW-16 a session scope that is already over sends and records nothing', async () => {
    const hook = rendered(AbortSignal.abort());
    await act(async () => {
      hook.result.current.send(request);
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    // Nothing answers a request here: one that left would fail the case.
    expect(lastOf(hook)?.outcome).toBe('not_sent');
    expect(storedRecord()).toBeNull();
  });

  it('STW-19 an answer that arrives after the session scope is over resolves the record and moves nobody', async () => {
    const scope = new AbortController();
    onPost(() => {
      scope.abort();
      return accepted();
    });
    const hook = await started(rendered(scope.signal));
    expect(lastOf(hook)?.outcome).toEqual({ arrived: firstKey() });
    expect(storedRecord()).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it.each([
    ['its answer', () => accepted(), nothing],
    ['the read after a lost answer', lost, found],
  ])(
    'STW-49 a start that %s shows arrived after the participant left takes them nowhere',
    async (_name, answer, read) => {
      const held = Promise.withResolvers<null>();
      onPost(async () => {
        await held.promise;
        return answer();
      });
      onRead(read);
      const hook = rendered();
      act(() => {
        hook.result.current.send(request);
      });
      await soon(() => {
        expect(posts).toHaveLength(1);
      });
      const { queryKey } = storyListOptions(OWNER_TAG);
      hook.client.setQueryData(queryKey, { pages: [], pageParams: [] });
      hook.unmount();
      held.resolve(null);
      await soon(() => {
        expect(storedRecord()).toBeNull();
      });
      await settle();
      expect(push).not.toHaveBeenCalled();
      expect(hook.client.getQueryState(queryKey)?.isInvalidated).toBe(true);
    },
  );

  it('STW-49 whoever left and came back before the answer is taken to the start', async () => {
    const held = Promise.withResolvers<null>();
    onPost(async () => {
      await held.promise;
      return accepted();
    });
    const left = rendered();
    act(() => {
      left.result.current.send(request);
    });
    await soon(() => {
      expect(posts).toHaveLength(1);
    });
    left.unmount();
    const back = rendered();
    expect(isBlocked(back)).toBe(true);
    held.resolve(null);
    await soon(() => {
      expect(push).toHaveBeenCalledTimes(1);
    });
    expect(push).toHaveBeenCalledWith(`/stories/starts/${firstKey()}`);
  });

  it('STW-49 a list whose read began before the start arrived is read again', async () => {
    onPost(() => accepted());
    let listReads = 0;
    server.use(
      http.get('*/api/stories', async () => {
        listReads += 1;
        if (listReads === 1) {
          await new Promise<never>(() => undefined);
        }
        return HttpResponse.json({ items: [story(1)] });
      }),
    );
    const hook = rendered();
    const list = new InfiniteQueryObserver(
      hook.client,
      storyListOptions(OWNER_TAG),
    );
    const stop = list.subscribe(() => undefined);
    await soon(() => {
      expect(listReads).toBe(1);
    });
    await started(hook);
    await soon(() => {
      expect(list.getCurrentResult().data?.pages).toHaveLength(1);
    });
    expect(listReads).toBe(2);
    stop();
  });

  it('STW-20 after a lost answer with the session scope over, nothing is read', async () => {
    const scope = new AbortController();
    onPost(() => {
      scope.abort();
      return lost();
    });
    onRead(nothing);
    const hook = await started(rendered(scope.signal));
    expect(lastOf(hook)?.outcome).toBe('unknown');
    expect(reads).toHaveLength(0);
    expect(storedRecord()).not.toBeNull();
  });

  it('STW-21 an owner refusal of the read after a lost answer reaches the session scope and keeps the record', async () => {
    onPost(lost);
    onRead(() => refusal(409, 'web_owner_changed'));
    const hook = await started();
    expect(hook.client.getMutationCache().getAll()[0]?.state).toMatchObject({
      status: 'error',
      error: { code: 'web_owner_changed' },
    });
    expect(lastOf(hook)?.outcome).toBe('unknown');
    expect(storedRecord()).not.toBeNull();
  });

  it('STW-16 a start is never held back until the browser says it is online', async () => {
    onPost(() => accepted());
    onlineManager.setOnline(false);
    try {
      const hook = await started();
      expect(lastOf(hook)?.outcome).toEqual({ arrived: firstKey() });
      expect(posts).toHaveLength(1);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('STW-90 STW-20 an answer lost with the connection is uncertain at once, without waiting for it', async () => {
    onPost(() => {
      onlineManager.setOnline(false);
      return lost();
    });
    onRead(lost);
    try {
      const hook = await started();
      expect(lastOf(hook)?.outcome).toBe('unknown');
      expect(storedRecord()).not.toBeNull();
      expect(posts).toHaveLength(1);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('STW-21 an owner refusal keeps the record and reads nothing', async () => {
    onPost(() => refusal(409, 'web_owner_changed'));
    onRead(nothing);
    const hook = await started();
    expect(lastOf(hook)?.outcome).toBe('unknown');
    expect(reads).toHaveLength(0);
    expect(storedRecord()).not.toBeNull();
  });
});
