// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  beginNarrativeBrowser,
  NARRATIVE_BROWSER_TIMEOUT_MS,
} from './narrative-browser';
import {
  prepareNarrativeRequest,
  type PreparedNarrativeRequest,
} from './narrative-exchange';
import {
  deferred,
  makeBoundOwner,
  registerTestCoordinator,
  staffRef,
} from '@/src/test/web-owner-fixture';

const TAG = `v1.player.${'a'.repeat(64)}`;
const KEY = 'fedcba98-7654-4321-a0b1-c2d3e4f50617';
const CAMPAIGN = 'abcdef01-2345-4678-89ab-cdef01234567';
const sceneId = (n: number) =>
  `${n.toString(16).padStart(8, '0')}-5555-4555-8555-555555555555`;
const P = '/api/application/v1';

const opening = {
  kind: 'opening.v1',
  clientOperationId: KEY,
  source: { kind: 'prompt', prompt: 'A lantern flickers.' },
};
const receipt = (state: string, extra: Record<string, unknown> = {}) => ({
  clientOperationId: KEY,
  kind: 'opening',
  campaignId: CAMPAIGN,
  version: 2,
  state,
  reason: null,
  result: state === 'published' ? { sceneId: sceneId(1), sequence: 1 } : null,
  ...extra,
});
const current = () => ({
  campaignId: CAMPAIGN,
  viewVersion: 3,
  activeOperation: null,
  state: 'playable',
  scene: {
    sceneId: sceneId(2),
    sequence: 2,
    parentSceneId: sceneId(1),
    title: 'Scene 2',
    paragraphs: ['The tide turns.'],
    offer: {
      offerId: 'cdef0123-4567-4890-8bcd-ef0123456789',
      prompt: 'What now?',
      choices: [
        {
          choiceId: 'def01234-5678-4901-9cde-f01234567890',
          label: 'Wait',
          description: null,
        },
      ],
    },
  },
  canChoose: true,
});

const PUT_REQ = prepareNarrativeRequest(
  { id: 'opening', clientOperationId: KEY },
  opening,
) as PreparedNarrativeRequest;
const GET_REQ = prepareNarrativeRequest({
  id: 'current',
  campaignId: CAMPAIGN,
}) as PreparedNarrativeRequest;

function marked(
  status: number,
  body: unknown,
  owner: string | null = status < 300 ? TAG : null,
) {
  const headers = new Headers({
    'X-Offscreen-Web-Protocol': '1',
    'Content-Type': 'application/json; charset=utf-8',
  });
  if (owner !== null) headers.set('X-Offscreen-Owner', owner);
  return new Response(JSON.stringify(body), { status, headers });
}

type Call = { url: string; init: RequestInit };
function stubFetch(
  impl: (call: Call, n: number) => Response | Promise<Response>,
) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(impl({ url, init }, calls.length - 1));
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

const turns = async (n = 30) => {
  for (let i = 0; i < n; i += 1) await Promise.resolve();
};

describe('exact fetch and ordinary outcomes', () => {
  it('sends one exact GET and PUT with owner header only, then settles', async () => {
    const { capture, coordinator } = setup();
    const calls = stubFetch((c) =>
      c.init.method === 'PUT'
        ? marked(202, receipt('preparing'))
        : marked(200, current()),
    );
    const put = beginNarrativeBrowser(capture, PUT_REQ);
    expect(put.started).toBe(true);
    expect(await put.result).toMatchObject({
      kind: 'ok',
      success: { routeId: 'opening', status: 202 },
    });
    expect(await put.settled).toBe('settled');
    const get = beginNarrativeBrowser(capture, GET_REQ);
    expect(await get.result).toMatchObject({
      kind: 'ok',
      success: { routeId: 'current' },
    });
    await get.settled;
    expect(calls).toHaveLength(2);
    const [putCall, getCall] = calls;
    expect(putCall?.url).toBe(`${P}/campaign-launches/${KEY}`);
    expect(putCall?.init).toMatchObject({
      method: 'PUT',
      body: PUT_REQ.body,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
    });
    const headers = new Headers(putCall?.init.headers);
    expect(headers.get('X-Offscreen-Owner')).toBe(TAG);
    expect(headers.get('Content-Type')).toBe('application/json');
    for (const forbidden of ['cookie', 'origin', 'authorization'])
      expect(headers.has(forbidden)).toBe(false);
    expect(getCall?.url).toBe(`${P}/campaigns/${CAMPAIGN}`);
    expect(getCall?.init.method).toBe('GET');
    expect('body' in (getCall?.init ?? {})).toBe(false);
    expect(new Headers(getCall?.init.headers).has('content-type')).toBe(false);
    expect(coordinator.ended).toEqual([]);
    expect(capture.fence.isCurrent(capture)).toBe(true);
  });

  it('preflight failures are started=false with zero fetch calls', async () => {
    const calls = stubFetch(() => marked(200, current()));
    const a = setup();
    a.fence.suspend();
    const suspended = beginNarrativeBrowser(a.capture, GET_REQ);
    const b = makeBoundOwner(staffRef());
    const staff = beginNarrativeBrowser(b.capture, GET_REQ);
    const c = setup();
    const aborted = new AbortController();
    aborted.abort();
    const abortedFlight = beginNarrativeBrowser(
      c.capture,
      GET_REQ,
      aborted.signal,
    );
    const d = setup();
    const invalid = beginNarrativeBrowser(d.capture, {
      method: 'GET',
      target: 'https://evil.test/x',
      body: null,
    });
    const e = setup();
    e.fence.retire();
    const retired = beginNarrativeBrowser(e.capture, GET_REQ);
    for (const flight of [suspended, staff, abortedFlight, invalid, retired]) {
      expect(flight.started).toBe(false);
      expect(await flight.result).toEqual({ kind: 'not-started' });
      expect(await flight.settled).toBe('settled');
    }
    expect(calls).toHaveLength(0);
    expect(c.fence.isCurrent(c.capture)).toBe(true);
  });

  it('sync throw, rejection and unmarked response are started, sanitized and suspend the owner once', async () => {
    const cases: Array<[string, () => Response | Promise<Response>, string]> = [
      [
        'throw',
        () => {
          throw new Error('secret network text');
        },
        'unavailable',
      ],
      ['reject', () => Promise.reject(new Error('secret')), 'unavailable'],
      ['unmarked', () => new Response('{}', { status: 200 }), 'protocol'],
    ];
    for (const [name, make, kind] of cases) {
      const { capture, coordinator } = setup();
      const calls = stubFetch(make);
      const flight = beginNarrativeBrowser(capture, GET_REQ);
      expect(flight.started, name).toBe(true);
      const outcome = await flight.result;
      expect(outcome.kind, name).toBe(kind);
      expect(JSON.stringify(outcome)).not.toContain('secret');
      await flight.settled;
      expect(calls, 'no automatic retry').toHaveLength(1);
      expect(capture.fence.isCurrent(capture)).toBe(false);
      expect(coordinator.ended).toEqual([]);
    }
  });

  it('owner effects: only exact 401 and owner-change end the owner; domain and ordinary host refusals do not', async () => {
    const table: Array<
      [
        number,
        unknown,
        string,
        'end-denied' | 'end-changed' | 'suspend' | 'none',
      ]
    > = [
      [401, { code: 'unauthenticated' }, 'denied', 'end-denied'],
      [409, { code: 'web_owner_changed' }, 'changed', 'end-changed'],
      [503, { code: 'web_unavailable' }, 'unavailable', 'suspend'],
      [409, { code: 'key-conflict' }, 'domain', 'none'],
      [503, { code: 'admission-unknown' }, 'domain', 'none'],
      [404, { code: 'web_not_found' }, 'host-refused', 'none'],
      [429, { code: 'web_rate_limited' }, 'host-refused', 'none'],
      [400, { code: 'web_malformed' }, 'host-refused', 'none'],
    ];
    for (const [status, body, kind, effect] of table) {
      const { capture, coordinator } = setup();
      stubFetch(() => marked(status, body));
      const flight = beginNarrativeBrowser(capture, PUT_REQ);
      const outcome = await flight.result;
      await flight.settled;
      expect(outcome.kind, JSON.stringify(body)).toBe(kind);
      if (effect === 'end-denied')
        expect(coordinator.ended.map((e) => e.reason)).toEqual(['denied']);
      else if (effect === 'end-changed')
        expect(coordinator.ended.map((e) => e.reason)).toEqual(['changed']);
      else expect(coordinator.ended).toEqual([]);
      expect(capture.fence.isCurrent(capture)).toBe(effect === 'none');
    }
    // A mismatched owner on a 200 never adopts an owner.
    const { capture, coordinator } = setup();
    stubFetch(() => marked(200, current(), `v1.player.${'b'.repeat(64)}`));
    const flight = beginNarrativeBrowser(capture, GET_REQ);
    expect((await flight.result).kind).toBe('protocol');
    await flight.settled;
    expect(coordinator.ended).toEqual([]);
  });
});

/** Body whose read never ends and whose cancel is externally controlled. */
function hangingBody() {
  const gate = deferred<void>();
  const probe = { pulls: 0, cancels: 0, cancelDone: false };
  const stream = new ReadableStream<Uint8Array>(
    {
      pull() {
        probe.pulls += 1;
        return new Promise<void>(() => undefined);
      },
      async cancel() {
        probe.cancels += 1;
        await gate.promise;
        probe.cancelDone = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { probe, stream, release: () => gate.resolve() };
}
const streamResponse = (stream: ReadableStream<Uint8Array>) =>
  new Response(stream, {
    status: 200,
    headers: {
      'X-Offscreen-Web-Protocol': '1',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Offscreen-Owner': TAG,
    },
  });

describe('logical deadline versus actual settlement', () => {
  it('unresolved fetch past 5s: logical unavailable, settled pending until the late body is really cancelled once', async () => {
    vi.useFakeTimers();
    const { capture } = setup();
    const gate = deferred<Response>();
    stubFetch(() => gate.promise);
    const flight = beginNarrativeBrowser(capture, PUT_REQ);
    let settledDone = false;
    void flight.settled.then(() => {
      settledDone = true;
    });
    await vi.advanceTimersByTimeAsync(NARRATIVE_BROWSER_TIMEOUT_MS);
    expect(await flight.result).toEqual({ kind: 'unavailable' });
    expect(capture.fence.isCurrent(capture)).toBe(false);
    await turns();
    expect(settledDone).toBe(false);
    const late = hangingBody();
    gate.resolve(streamResponse(late.stream));
    await turns();
    expect(late.probe.cancels).toBe(1);
    expect(late.probe.pulls).toBe(0);
    expect(settledDone).toBe(false); // the actual cancel is still pending
    late.release();
    expect(await flight.settled).toBe('settled');
    expect(late.probe.cancelDone).toBe(true);
    expect(late.probe.cancels).toBe(1);
  });

  it('delayed timer is caught by the monotonic checkpoint on the late response', async () => {
    vi.useFakeTimers();
    const { capture } = setup();
    const gate = deferred<Response>();
    stubFetch(() => gate.promise);
    const flight = beginNarrativeBrowser(capture, GET_REQ);
    // Move time past the budget without firing the timer.
    vi.setSystemTime(Date.now() + 6000);
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 6000);
    const late = hangingBody();
    gate.resolve(streamResponse(late.stream));
    await turns();
    late.release();
    expect(await flight.result).toEqual({ kind: 'unavailable' });
    await flight.settled;
    expect(late.probe.pulls).toBeLessThanOrEqual(1);
    expect(late.probe.cancels).toBe(1);
    vi.restoreAllMocks();
  });

  it('caller abort during pending fetch is cancelled; late response is never read', async () => {
    const { capture, coordinator } = setup();
    const gate = deferred<Response>();
    stubFetch(() => gate.promise);
    const abort = new AbortController();
    const flight = beginNarrativeBrowser(capture, GET_REQ, abort.signal);
    abort.abort();
    expect(await flight.result).toEqual({ kind: 'cancelled' });
    let done = false;
    void flight.settled.then(() => {
      done = true;
    });
    await turns();
    expect(done).toBe(false);
    const late = hangingBody();
    gate.resolve(streamResponse(late.stream));
    await turns();
    late.release();
    expect(await flight.settled).toBe('settled');
    expect(late.probe.pulls).toBe(0);
    expect(late.probe.cancels).toBe(1);
    expect(coordinator.ended).toEqual([]);
    expect(capture.fence.isCurrent(capture)).toBe(true);
  });

  it('abort after headers while read and cancel are pending: logical early, settled waits for real cleanup', async () => {
    const { capture } = setup();
    const body = hangingBody();
    stubFetch(() => streamResponse(body.stream));
    const abort = new AbortController();
    const flight = beginNarrativeBrowser(capture, GET_REQ, abort.signal);
    for (let i = 0; i < 40 && body.probe.pulls === 0; i += 1) await turns(5);
    expect(body.probe.pulls).toBe(1);
    abort.abort();
    expect(await flight.result).toEqual({ kind: 'cancelled' });
    let done = false;
    void flight.settled.then(() => {
      done = true;
    });
    await turns();
    expect(body.probe.cancels).toBe(1);
    expect(done).toBe(false);
    body.release();
    expect(await flight.settled).toBe('settled');
    expect(body.probe.cancelDone).toBe(true);
  });

  it('suspension then same-fence resume: the old flight cannot touch the fresh capture', async () => {
    const { fence, capture, coordinator } = setup();
    const gate = deferred<Response>();
    const calls = stubFetch(() => gate.promise);
    const flight = beginNarrativeBrowser(capture, PUT_REQ);
    fence.suspend();
    expect(await flight.result).toEqual({ kind: 'cancelled' });
    expect(fence.resumeSame(TAG)).toBe(true);
    const fresh = fence.capture();
    expect(fence.isCurrent(fresh)).toBe(true);
    const late = hangingBody();
    gate.resolve(streamResponse(late.stream));
    await turns();
    late.release();
    expect(await flight.settled).toBe('settled');
    expect(calls).toHaveLength(1);
    expect(fence.isCurrent(fresh)).toBe(true);
    expect(coordinator.ended).toEqual([]);
    expect(late.probe.pulls).toBe(0);
  });
});
