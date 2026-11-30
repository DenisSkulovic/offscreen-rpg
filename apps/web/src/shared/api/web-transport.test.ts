import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebOwnerInactive } from './web-owner';
import {
  WebLifecycleBusy,
  WebLifecycleFailed,
  WebOwnerChanged,
  WebOwnerDenied,
  WebProtocolError,
  WebTransportUnavailable,
  isOwnerCookieUncertain,
  isOwnerLifecycleActive,
  revalidateAndResume,
  revalidateOwner,
  runOwnerLifecycle,
  webFetch,
} from './web-transport';
import {
  deferred,
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
  playerRef,
  playerTag,
  registerTestCoordinator,
  staffRef,
  staffTag,
} from '@/src/test/web-owner-fixture';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function install(respond: Parameters<typeof makeFetchStub>[0]) {
  const fetchStub = makeFetchStub(respond);
  vi.stubGlobal('fetch', fetchStub.stub);
  return fetchStub;
}

describe('webFetch classification', () => {
  it('sends the capture tag, returns a marked matching response', async () => {
    const owner = makeBoundOwner();
    const f = install(() => markedResponse(owner.capture.ref.tag, { body: { ok: 1 } }));
    const res = await webFetch(owner.capture, '/stories');
    expect(await res.json()).toEqual({ ok: 1 });
    expect(f.calls).toEqual([
      { url: '/api/web/v1/stories', method: 'GET', ownerHeader: owner.capture.ref.tag },
    ]);
    expect(owner.fence.getState()).toBe('active');
  });

  it('marked 409 web_owner_changed retires the owner and never reaches the domain handler', async () => {
    const owner = makeBoundOwner();
    const co = registerTestCoordinator(owner.fence);
    install(() => markedResponse(owner.capture.ref.tag, { status: 409, body: { code: 'web_owner_changed' } }));
    await expect(webFetch(owner.capture, '/stories')).rejects.toBeInstanceOf(WebOwnerChanged);
    expect(owner.fence.getState()).toBe('retired');
    expect(co.ended).toEqual([{ fence: owner.fence, reason: 'changed' }]);
  });

  it('an ordinary marked 409 domain conflict is returned, owner stays active', async () => {
    const owner = makeBoundOwner();
    install(() => markedResponse(owner.capture.ref.tag, { status: 409, body: { code: 'version_conflict' } }));
    const res = await webFetch(owner.capture, '/stories');
    expect(res.status).toBe(409);
    expect(owner.fence.getState()).toBe('active');
  });

  it('negative: UNMARKED 409 (old API) is a protocol error and suspends, never a domain conflict', async () => {
    const owner = makeBoundOwner();
    install(() => markedResponse(null, { status: 409, marked: false, body: { code: 'version_conflict' } }));
    await expect(webFetch(owner.capture, '/stories')).rejects.toBeInstanceOf(WebProtocolError);
    expect(owner.fence.getState()).toBe('suspended');
  });

  it('negative: marked 409 owner mismatch is not retried under a replacement tag', async () => {
    const owner = makeBoundOwner();
    const f = install(() => markedResponse(playerTag('c'), { status: 409, body: { code: 'web_owner_changed' } }));
    await expect(webFetch(owner.capture, '/stories')).rejects.toBeInstanceOf(WebOwnerChanged);
    expect(f.calls).toHaveLength(1);
    expect(owner.fence.getState()).toBe('retired');
  });

  it('a 2xx carrying a foreign tag is an owner change, not success', async () => {
    const owner = makeBoundOwner();
    install(() => markedResponse(playerTag('c')));
    await expect(webFetch(owner.capture, '/stories')).rejects.toBeInstanceOf(WebOwnerChanged);
    expect(owner.fence.getState()).toBe('retired');
  });

  it('a 2xx without exactly one owner header is a protocol error', async () => {
    const owner = makeBoundOwner();
    install(() => markedResponse(null));
    await expect(webFetch(owner.capture, '/stories')).rejects.toBeInstanceOf(WebProtocolError);
    expect(owner.fence.getState()).toBe('suspended');
  });

  it('401 retires as denied', async () => {
    const owner = makeBoundOwner();
    const co = registerTestCoordinator(owner.fence);
    install(() => markedResponse(null, { status: 401 }));
    await expect(webFetch(owner.capture, '/stories')).rejects.toBeInstanceOf(WebOwnerDenied);
    expect(owner.fence.getState()).toBe('retired');
    expect(co.ended[0]?.reason).toBe('denied');
  });

  it('marked 503 suspends (not sign-out) and does not retry', async () => {
    const owner = makeBoundOwner();
    const f = install(() => markedResponse(null, { status: 503 }));
    await expect(webFetch(owner.capture, '/stories')).rejects.toBeInstanceOf(WebTransportUnavailable);
    expect(owner.fence.getState()).toBe('suspended');
    expect(f.calls).toHaveLength(1);
  });

  it('network failure suspends; timeout suspends', async () => {
    const owner = makeBoundOwner();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    await expect(webFetch(owner.capture, '/stories')).rejects.toMatchObject({ cause_: 'network' });
    expect(owner.fence.getState()).toBe('suspended');

    vi.useFakeTimers();
    const slow = makeBoundOwner();
    vi.stubGlobal('fetch', (_u: string, init: RequestInit) =>
      new Promise((_res, rej) => {
        init.signal?.addEventListener('abort', () => rej(new DOMException('x', 'AbortError')));
      }),
    );
    const pending = webFetch(slow.capture, '/stories', { timeoutMs: 50 });
    const assertion = expect(pending).rejects.toMatchObject({ cause_: 'timeout' });
    await vi.advanceTimersByTimeAsync(60);
    await assertion;
    expect(slow.fence.getState()).toBe('suspended');
  });

  it('delayed response after suspension is discarded (old activation cannot dispatch)', async () => {
    const owner = makeBoundOwner();
    const gate = deferred<Response>();
    install(() => gate.promise);
    const pending = webFetch(owner.capture, '/stories');
    owner.fence.suspend();
    gate.resolve(markedResponse(owner.capture.ref.tag));
    await expect(pending).rejects.toBeInstanceOf(WebOwnerInactive);
  });

  it('negative: suspended/stale capture sends no request', async () => {
    const owner = makeBoundOwner();
    const f = install(() => markedResponse(owner.capture.ref.tag));
    owner.fence.suspend();
    owner.fence.resumeSame(owner.capture.ref.tag);
    await expect(webFetch(owner.capture, '/stories')).rejects.toBeInstanceOf(WebOwnerInactive);
    expect(f.calls).toHaveLength(0);
  });

  it('rejects unadmitted routes, wrong purpose, caller owner header and URL tags before fetch', async () => {
    const owner = makeBoundOwner();
    const f = install(() => markedResponse(owner.capture.ref.tag));
    await expect(webFetch(owner.capture, '/nope')).rejects.toBeInstanceOf(TypeError);
    await expect(webFetch(owner.capture, '/admin/players')).rejects.toBeInstanceOf(TypeError);
    await expect(webFetch(owner.capture, '/stories?ownerTag=x')).rejects.toBeInstanceOf(TypeError);
    await expect(
      webFetch(owner.capture, '/stories', { headers: { 'X-Offscreen-Owner': 'x' } }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(f.calls).toHaveLength(0);
  });
});

describe('revalidateOwner (observation)', () => {
  it('classifies same / denied / unavailable without mutating anything, using the purpose route', async () => {
    const ref = playerRef();
    let next: () => Response = () => markedResponse(ref.tag);
    const f = install(() => next());
    expect(await revalidateOwner(ref)).toBe('same');
    next = () => markedResponse(playerTag('c'));
    expect(await revalidateOwner(ref)).toBe('denied');
    next = () => markedResponse(null, { status: 401 });
    expect(await revalidateOwner(ref)).toBe('denied');
    next = () => markedResponse(null, { status: 503 });
    expect(await revalidateOwner(ref)).toBe('unavailable');
    next = () => markedResponse(ref.tag, { marked: false });
    expect(await revalidateOwner(ref)).toBe('unavailable');
    expect(f.calls.every((c) => c.url === '/api/web/v1/me' && c.ownerHeader === ref.tag)).toBe(true);
    next = () => markedResponse(staffTag());
    await revalidateOwner(staffRef());
    expect(f.calls.at(-1)?.url).toBe('/api/web/v1/admin/me');
  });

  it('revalidateAndResume resumes only the same ref with a new activation', async () => {
    const owner = makeBoundOwner();
    install(() => markedResponse(owner.capture.ref.tag));
    expect(await revalidateAndResume(owner.fence)).toBe('same');
    expect(owner.fence.getState()).toBe('active');
    expect(owner.fence.isCurrent(owner.capture)).toBe(false);
  });

  it('revalidateAndResume retires on a changed tag and stays suspended when unavailable', async () => {
    const changed = makeBoundOwner();
    install(() => markedResponse(playerTag('c')));
    expect(await revalidateAndResume(changed.fence)).toBe('denied');
    expect(changed.fence.getState()).toBe('retired');

    const down = makeBoundOwner();
    install(() => markedResponse(null, { status: 503 }));
    expect(await revalidateAndResume(down.fence)).toBe('unavailable');
    expect(down.fence.getState()).toBe('suspended');
  });
});

describe('runOwnerLifecycle', () => {
  const renewHandler = (tags: { player: string; staff?: string }) => (call: { url: string }) => {
    if (call.url.endsWith('/session/refresh')) return markedResponse(tags.player);
    if (call.url.endsWith('/admin/me')) return markedResponse(tags.staff ?? staffTag());
    return markedResponse(tags.player);
  };

  it('overlapping renew triggers share ONE POST; unchanged tag resumes without navigation', async () => {
    const owner = makeBoundOwner();
    const co = registerTestCoordinator(owner.fence);
    const f = install(renewHandler({ player: owner.capture.ref.tag }));
    const first = runOwnerLifecycle(owner.capture, 'renew');
    expect(owner.fence.getState()).toBe('suspended'); // synchronous
    expect(isOwnerLifecycleActive()).toBe(true);
    const second = runOwnerLifecycle(owner.capture, 'renew');
    expect(second).toBe(first);
    const result = await first;
    expect(result).toMatchObject({ kind: 'renewed', player: 'resumed', staff: [] });
    expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    expect(f.calls.find((c) => c.method === 'POST')?.ownerHeader).toBe(owner.capture.ref.tag);
    expect(co.navigations).toEqual([]);
    expect(co.hints).toEqual(['renew:start', 'renew:settled']);
    expect(owner.fence.getState()).toBe('active');
    expect(isOwnerLifecycleActive()).toBe(false);
  });

  it('a different lifecycle kind during a flight is refused (single permit)', async () => {
    const owner = makeBoundOwner();
    registerTestCoordinator(owner.fence);
    const gate = deferred<Response>();
    const f = install((call) => (call.method === 'POST' ? gate.promise : markedResponse(owner.capture.ref.tag)));
    const flight = runOwnerLifecycle(owner.capture, 'renew');
    await expect(runOwnerLifecycle(owner.capture, 'sign-out')).rejects.toBeInstanceOf(WebLifecycleBusy);
    gate.resolve(markedResponse(owner.capture.ref.tag));
    await flight;
    expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('old capture cannot dispatch while the renewal response is delayed', async () => {
    const owner = makeBoundOwner();
    registerTestCoordinator(owner.fence);
    const gate = deferred<Response>();
    const f = install((call) => (call.method === 'POST' ? gate.promise : markedResponse(owner.capture.ref.tag)));
    const flight = runOwnerLifecycle(owner.capture, 'renew');
    await expect(webFetch(owner.capture, '/stories')).rejects.toBeInstanceOf(WebOwnerInactive);
    expect(f.calls.filter((c) => c.url.includes('/stories'))).toHaveLength(0);
    gate.resolve(markedResponse(owner.capture.ref.tag));
    await flight;
    expect(owner.fence.isCurrent(owner.capture)).toBe(false); // new activation only
  });

  it('changed tag after renewal retires without navigation; no request is replayed', async () => {
    const owner = makeBoundOwner();
    const co = registerTestCoordinator(owner.fence);
    const f = install((call) =>
      call.url.endsWith('/session/refresh') ? markedResponse(owner.capture.ref.tag) : markedResponse(playerTag('c')),
    );
    const result = await runOwnerLifecycle(owner.capture, 'renew');
    expect(result).toMatchObject({ kind: 'renewed', player: 'retired' });
    expect(owner.fence.getState()).toBe('retired');
    expect(co.ended).toEqual([{ fence: owner.fence, reason: 'denied' }]);
    expect(co.navigations).toEqual([]);
    expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('401 on the renewal POST retires the player', async () => {
    const owner = makeBoundOwner();
    registerTestCoordinator(owner.fence);
    install(() => markedResponse(null, { status: 401 }));
    await expect(runOwnerLifecycle(owner.capture, 'renew')).rejects.toBeInstanceOf(WebOwnerDenied);
    expect(owner.fence.getState()).toBe('retired');
  });

  it('marked 503 on renewal: settled failure, owner stays suspended, no replay', async () => {
    const owner = makeBoundOwner();
    registerTestCoordinator(owner.fence);
    const f = install(() => markedResponse(null, { status: 503 }));
    await expect(runOwnerLifecycle(owner.capture, 'renew')).rejects.toMatchObject({ settled: true });
    expect(owner.fence.getState()).toBe('suspended');
    expect(isOwnerCookieUncertain(owner.fence)).toBe(false);
    expect(f.calls).toHaveLength(1);
  });

  it('negative: unknown cookie effect (network/timeout) stays suspended; revalidation refuses and sends nothing', async () => {
    const owner = makeBoundOwner();
    registerTestCoordinator(owner.fence);
    const f = install(() => {
      throw new TypeError('connection reset');
    });
    const err = await runOwnerLifecycle(owner.capture, 'renew').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WebLifecycleFailed);
    expect((err as WebLifecycleFailed).settled).toBe(false);
    expect(isOwnerCookieUncertain(owner.fence)).toBe(true);
    const before = f.calls.length;
    expect(await revalidateAndResume(owner.fence)).toBe('unavailable');
    expect(owner.fence.getState()).toBe('suspended');
    expect(f.calls).toHaveLength(before);
  });

  it('simultaneous player+staff suspension; each resumes only its own matching ref', async () => {
    const player = makeBoundOwner(playerRef());
    const staff = makeBoundOwner(staffRef());
    registerTestCoordinator(player.fence, () => [player.fence, staff.fence]);
    install((call) => {
      if (call.url.endsWith('/session/refresh')) return markedResponse(player.capture.ref.tag);
      if (call.url.endsWith('/admin/me')) return markedResponse(staffTag('d')); // staff changed
      return markedResponse(player.capture.ref.tag);
    });
    const flight = runOwnerLifecycle(player.capture, 'renew');
    expect(player.fence.getState()).toBe('suspended');
    expect(staff.fence.getState()).toBe('suspended');
    const result = await flight;
    expect(result).toMatchObject({ kind: 'renewed', player: 'resumed' });
    expect(player.fence.getState()).toBe('active');
    expect(staff.fence.getState()).toBe('retired'); // never adopts the new staff ref
    expect(staff.fence.ref.tag).toBe(staffTag('b'));
  });

  it('staff matching resumes; player denial retires staff too (never resumes under a lost base)', async () => {
    const ok = makeBoundOwner(playerRef());
    const okStaff = makeBoundOwner(staffRef());
    registerTestCoordinator(ok.fence, () => [ok.fence, okStaff.fence]);
    install((call) =>
      call.url.endsWith('/admin/me') ? markedResponse(staffTag('b')) : markedResponse(ok.capture.ref.tag),
    );
    expect(await runOwnerLifecycle(ok.capture, 'renew')).toMatchObject({ player: 'resumed' });
    expect(okStaff.fence.getState()).toBe('active');

    const lost = makeBoundOwner(playerRef('e'));
    const lostStaff = makeBoundOwner(staffRef('e'));
    registerTestCoordinator(lost.fence, () => [lost.fence, lostStaff.fence]);
    install((call) =>
      call.url.endsWith('/session/refresh') ? markedResponse(lost.capture.ref.tag)
      : call.url.endsWith('/admin/me') ? markedResponse(lostStaff.capture.ref.tag)
      : markedResponse(null, { status: 401 }),
    );
    expect(await runOwnerLifecycle(lost.capture, 'renew')).toMatchObject({ player: 'retired' });
    expect(lostStaff.fence.getState()).toBe('retired');
  });

  it('sign-out retires, navigates once to the safe destination and is never replayed', async () => {
    const owner = makeBoundOwner();
    const co = registerTestCoordinator(owner.fence);
    const f = install(() => markedResponse(owner.capture.ref.tag));
    const result = await runOwnerLifecycle(owner.capture, 'sign-out');
    expect(result).toEqual({ kind: 'transitioned', transition: 'sign-out', destination: '/' });
    expect(co.navigations).toEqual(['/']);
    expect(owner.fence.getState()).toBe('retired');
    expect(f.calls).toHaveLength(1);
    await expect(runOwnerLifecycle(owner.capture, 'sign-out')).rejects.toBeInstanceOf(WebOwnerInactive);
    expect(f.calls).toHaveLength(1);
  });

  it('transitions reject unsafe destinations and wrong purpose before any request', async () => {
    const owner = makeBoundOwner();
    registerTestCoordinator(owner.fence);
    const f = install(() => markedResponse(owner.capture.ref.tag));
    await expect(runOwnerLifecycle(owner.capture, 'staff-enter', '//evil.example')).rejects.toBeInstanceOf(TypeError);
    await expect(runOwnerLifecycle(owner.capture, 'staff-enter')).rejects.toBeInstanceOf(TypeError);
    await expect(runOwnerLifecycle(owner.capture, 'staff-exit', '/')).rejects.toBeInstanceOf(TypeError);
    expect(f.calls).toHaveLength(0);
    expect(owner.fence.getState()).toBe('active');
  });

  it('staff-enter validates but never adopts the new staff tag; a malformed tag fails settled', async () => {
    const owner = makeBoundOwner();
    const co = registerTestCoordinator(owner.fence);
    install(() => markedResponse(staffTag('f')));
    expect(await runOwnerLifecycle(owner.capture, 'staff-enter', '/control')).toMatchObject({
      kind: 'transitioned',
      destination: '/control',
    });
    expect(co.navigations).toEqual(['/control']);

    const bad = makeBoundOwner(playerRef('c'));
    registerTestCoordinator(bad.fence);
    install(() => markedResponse('not-a-staff-tag'));
    await expect(runOwnerLifecycle(bad.capture, 'staff-enter', '/control')).rejects.toBeInstanceOf(WebLifecycleFailed);
    expect(bad.fence.getState()).toBe('suspended');
  });
});
