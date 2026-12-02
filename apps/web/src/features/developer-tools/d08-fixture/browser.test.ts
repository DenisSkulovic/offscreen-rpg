// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebOwnerInactive } from '@/src/shared/api/web-owner';
import {
  makeBoundOwner,
  registerTestCoordinator,
  staffRef,
} from '@/src/test/web-owner-fixture';
import { D08_BROWSER_TIMEOUT_MS, runD08Browser } from './browser';

const TAG = `v1.player.${'a'.repeat(64)}`;
const OTHER = `v1.player.${'b'.repeat(64)}`;
const ALPHA = '/api/application/v1/fixtures/alpha';
const COMPUTE = '/api/application/v1/fixtures/compute';

function d08(
  status: number,
  body: string | null,
  opts: { tag?: string | null; marked?: boolean; type?: string | null } = {},
): Response {
  const headers = new Headers();
  if (opts.marked !== false) headers.set('x-offscreen-web-protocol', '1');
  if (opts.type !== null) {
    headers.set('content-type', opts.type ?? 'application/json; charset=utf-8');
  }
  if (opts.tag !== null && opts.tag !== undefined)
    headers.set('x-offscreen-owner', opts.tag);
  return new Response(body, { status, headers });
}
const alphaOk = (tag: string | null = TAG) =>
  d08(200, '{"fixtureId":"alpha","label":"Alpha fixture"}', { tag });
const err = (status: number, code: string) =>
  d08(status, JSON.stringify({ code }));

type Call = { url: string; init: RequestInit };
function stubFetch(
  impl: (call: Call, n: number) => Response | Promise<Response>,
) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return impl({ url, init }, calls.length - 1);
    }),
  );
  return calls;
}

function setup() {
  const owner = makeBoundOwner();
  const coordinator = registerTestCoordinator(owner.fence);
  return { ...owner, coordinator };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('runD08Browser request shape', () => {
  it('issues one literal same-origin GET with the capture owner header only', async () => {
    const { capture } = setup();
    const calls = stubFetch(() => alphaOk());
    const outcome = await runD08Browser(capture, { route: 'alpha' });
    expect(outcome).toEqual({
      kind: 'ok',
      dto: { fixtureId: 'alpha', label: 'Alpha fixture' },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(ALPHA);
    const init = calls[0]!.init;
    expect(init.method).toBe('GET');
    expect(init.redirect).toBe('error');
    expect(init.cache).toBe('no-store');
    expect(init.credentials).toBe('same-origin');
    expect(init.body).toBeUndefined();
    const headers = new Headers(init.headers);
    expect([...headers.keys()]).toEqual(['x-offscreen-owner']);
    expect(headers.get('x-offscreen-owner')).toBe(TAG);
  });

  it('posts the fixed canonical compute body', async () => {
    const { capture } = setup();
    const calls = stubFetch(() => d08(200, '{"sum":13}', { tag: TAG }));
    const outcome = await runD08Browser(capture, {
      route: 'compute',
      left: 4,
      right: 9,
    });
    expect(outcome).toEqual({ kind: 'ok', dto: { sum: 13 } });
    expect(calls[0]!.url).toBe(COMPUTE);
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.body).toBe('{"left":4,"right":9}');
    const headers = new Headers(calls[0]!.init.headers);
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('x-offscreen-owner')).toBe(TAG);
  });

  it('refuses invalid operands, non-player and retired captures before any fetch', async () => {
    const { capture, fence } = setup();
    const calls = stubFetch(() => alphaOk());
    await expect(
      runD08Browser(capture, { route: 'compute', left: -1, right: 2 }),
    ).rejects.toBeInstanceOf(RangeError);
    await expect(
      runD08Browser(capture, { route: 'compute', left: 1, right: 1000 }),
    ).rejects.toBeInstanceOf(RangeError);
    const staff = makeBoundOwner(staffRef());
    await expect(
      runD08Browser(staff.capture, { route: 'alpha' }),
    ).rejects.toBeInstanceOf(WebOwnerInactive);
    fence.retire();
    await expect(
      runD08Browser(capture, { route: 'alpha' }),
    ).rejects.toBeInstanceOf(WebOwnerInactive);
    expect(calls).toHaveLength(0);
  });

  it('rejects an already aborted caller signal without fetching', async () => {
    const { capture, fence } = setup();
    const calls = stubFetch(() => alphaOk());
    const controller = new AbortController();
    controller.abort();
    await expect(
      runD08Browser(capture, { route: 'alpha' }, controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toHaveLength(0);
    expect(fence.getState()).toBe('active');
  });
});

describe('runD08Browser owner outcomes', () => {
  it('retires through the coordinator only on validated 401 and 409', async () => {
    for (const [status, code, reason] of [
      [401, 'unauthenticated', 'denied'],
      [409, 'web_owner_changed', 'changed'],
    ] as const) {
      const { capture, fence, coordinator } = setup();
      stubFetch(() => err(status, code));
      const outcome = await runD08Browser(capture, { route: 'alpha' });
      expect(outcome).toEqual({ kind: reason });
      expect(fence.getState()).toBe('retired');
      expect(coordinator.ended.map((e) => e.reason)).toEqual([reason]);
      // Retired capture cannot issue a follow-on request.
      const calls = stubFetch(() => alphaOk());
      await expect(
        runD08Browser(capture, { route: 'alpha' }),
      ).rejects.toBeInstanceOf(WebOwnerInactive);
      expect(calls).toHaveLength(0);
    }
  });

  it('suspends without sign-out on 503, unmarked, foreign tag, bad type and redirect status', async () => {
    const cases: Array<[string, () => Response, string]> = [
      ['503', () => err(503, 'web_unavailable'), 'unavailable'],
      [
        'unmarked 401',
        () => d08(401, '{"code":"unauthenticated"}', { marked: false }),
        'protocol',
      ],
      [
        'unmarked 409',
        () => d08(409, '{"code":"web_owner_changed"}', { marked: false }),
        'protocol',
      ],
      ['foreign tag', () => alphaOk(OTHER), 'protocol'],
      ['missing tag', () => alphaOk(null), 'protocol'],
      [
        'html',
        () => d08(200, '<html></html>', { type: 'text/html' }),
        'protocol',
      ],
      ['302', () => d08(302, null), 'protocol'],
      ['204', () => d08(204, null, { tag: TAG }), 'protocol'],
      [
        'non canonical body',
        () =>
          d08(200, '{"label":"Alpha fixture","fixtureId":"alpha"}', {
            tag: TAG,
          }),
        'protocol',
      ],
    ];
    for (const [name, make, kind] of cases) {
      const { capture, fence, coordinator } = setup();
      const calls = stubFetch(make);
      const outcome = await runD08Browser(capture, { route: 'alpha' });
      expect(outcome.kind, name).toBe(kind);
      expect('dto' in outcome, name).toBe(false);
      expect(fence.getState(), name).toBe('suspended');
      expect(coordinator.ended, name).toEqual([]);
      expect(calls, name).toHaveLength(1);
    }
  });

  it('does not follow a redirect: fetch rejection suspends with exactly one call', async () => {
    const { capture, fence, coordinator } = setup();
    const calls = stubFetch(() => {
      throw new TypeError('redirect mode is set to error');
    });
    const outcome = await runD08Browser(capture, { route: 'alpha' });
    expect(outcome).toEqual({ kind: 'unavailable' });
    expect(calls).toHaveLength(1);
    expect(fence.getState()).toBe('suspended');
    expect(coordinator.ended).toEqual([]);
  });

  it('classifies a redirected response as protocol and makes no second call', async () => {
    const { capture, fence } = setup();
    const calls = stubFetch(() => {
      const response = alphaOk();
      Object.defineProperty(response, 'redirected', { value: true });
      return response;
    });
    const outcome = await runD08Browser(capture, { route: 'alpha' });
    expect(outcome).toEqual({ kind: 'protocol' });
    expect(calls).toHaveLength(1);
    expect(fence.getState()).toBe('suspended');
  });

  it('maps domain refusals to a static refused outcome while the owner stays current', async () => {
    const { capture, fence } = setup();
    stubFetch(() => err(404, 'web_not_found'));
    const outcome = await runD08Browser(capture, { route: 'alpha' });
    expect(outcome).toEqual({
      kind: 'refused',
      status: 404,
      code: 'web_not_found',
    });
    expect(fence.getState()).toBe('active');
  });

  it('bounds the body at 4096 bytes', async () => {
    const { capture, fence } = setup();
    stubFetch(() => d08(200, 'x'.repeat(4097), { tag: TAG }));
    const outcome = await runD08Browser(capture, { route: 'alpha' });
    expect(outcome).toEqual({ kind: 'protocol' });
    expect(fence.getState()).toBe('suspended');
  });
});

describe('runD08Browser lifetime', () => {
  it('never returns a DTO when the owner retires while the response is in flight', async () => {
    const { capture, fence } = setup();
    let release!: (r: Response) => void;
    stubFetch(() => new Promise<Response>((resolve) => (release = resolve)));
    const pending = runD08Browser(capture, { route: 'alpha' });
    pending.catch(() => undefined);
    fence.retire();
    release(alphaOk());
    await expect(pending).rejects.toBeInstanceOf(WebOwnerInactive);
  });

  it('aborts the request on suspension', async () => {
    const { capture, fence } = setup();
    let signal: AbortSignal | undefined;
    stubFetch(({ init }) => {
      signal = init.signal as AbortSignal;
      return new Promise<Response>((_, reject) =>
        signal!.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    });
    const pending = runD08Browser(capture, { route: 'alpha' });
    pending.catch(() => undefined);
    await Promise.resolve();
    fence.suspend();
    expect(signal!.aborted).toBe(true);
    await expect(pending).rejects.toBeDefined();
  });

  it('surfaces explicit caller cancellation as AbortError without suspending or retiring', async () => {
    const { capture, fence, coordinator } = setup();
    stubFetch(
      ({ init }) =>
        new Promise<Response>((_, reject) =>
          (init.signal as AbortSignal).addEventListener('abort', () =>
            reject(new Error('x')),
          ),
        ),
    );
    const controller = new AbortController();
    const pending = runD08Browser(
      capture,
      { route: 'alpha' },
      controller.signal,
    );
    pending.catch(() => undefined);
    await Promise.resolve();
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(fence.getState()).toBe('active');
    expect(coordinator.ended).toEqual([]);
  });

  it('times out a stalled body at 5000 ms as unavailable and suspends', async () => {
    vi.useFakeTimers();
    const { capture, fence, coordinator } = setup();
    stubFetch(({ init }) => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          (init.signal as AbortSignal).addEventListener('abort', () =>
            controller.error(new Error('aborted')),
          );
        },
      });
      return new Response(stream, {
        status: 200,
        headers: {
          'x-offscreen-web-protocol': '1',
          'content-type': 'application/json; charset=utf-8',
          'x-offscreen-owner': TAG,
        },
      });
    });
    const pending = runD08Browser(capture, { route: 'alpha' });
    await vi.advanceTimersByTimeAsync(D08_BROWSER_TIMEOUT_MS + 1);
    await expect(pending).resolves.toEqual({ kind: 'unavailable' });
    expect(fence.getState()).toBe('suspended');
    expect(coordinator.ended).toEqual([]);
  });
});
