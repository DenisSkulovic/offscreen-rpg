import { afterEach, describe, expect, it, vi } from 'vitest';
import { json, problemSchema, schema } from '../test/fixtures/answers';
import {
  pathsOutsideApi,
  unusableOrigins,
} from '../test/fixtures/refused-input';
import { ApiError } from './api-error';
import { requestJson, requestJsonFromOrigin } from './json-client';

// `fetch` is replaced, not answered by MSW: what the client hands `fetch` (cache, redirect,
// credentials, a same-origin path with no browser to resolve it) is itself what these cases prove,
// and they steer headers and body streams that never answer or break. The deadline timer is
// replaced so a case can end it without waiting.

const base = {
  path: '/api/stories/home',
  ownerTag: 'owner-1',
  schema,
  problemSchema,
};

function hang(status: number): Response {
  return new Response(
    new ReadableStream({
      start() {
        /* unread until the caller or the deadline stops the transport */
      },
    }),
    { status },
  );
}

function broken(status: number): Response {
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.error(new TypeError('incomplete'));
      },
    }),
    { status },
  );
}

function firstCall(mock: {
  mock: { calls: [string, RequestInit][] };
}): [string, RequestInit] {
  const call = mock.mock.calls[0];
  if (!call) {
    throw new Error('fetch was not called');
  }
  return call;
}

/** A fetch that never answers and rejects with its signal's reason, as Fetch does on abort. */
function untilAborted(init: RequestInit): Promise<Response> {
  const { promise, reject } = Promise.withResolvers<Response>();
  init.signal?.addEventListener('abort', () => {
    reject(init.signal?.reason);
  });
  return promise;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sending a call', () => {
  it('WH-2 WH-3 WH-8 WH-19 sends the owner, JSON and quote headers, no cookie and no-store, on a same-origin path', async () => {
    const fetchMock = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockResolvedValue(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await requestJson({
      ...base,
      method: 'POST',
      body: { n: 1 },
      quoteToken: 'quote-1',
    });
    const [url, init] = firstCall(fetchMock);
    expect(url).toBe('/api/stories/home');
    expect(init.cache).toBe('no-store');
    expect(init.redirect).toBe('error');
    expect(init.credentials).toBe('same-origin');
    const headers = new Headers(init.headers);
    expect(headers.get('X-Offscreen-Owner')).toBe('owner-1');
    expect(headers.get('X-Offscreen-Quote')).toBe('quote-1');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('cookie')).toBeNull();
    expect(init.body).toBe(JSON.stringify({ n: 1 }));
  });

  it('WH-3 WH-4 a plain read sends no quote header, content type or body', async () => {
    const fetchMock = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockResolvedValue(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await requestJson(base);
    const [, init] = firstCall(fetchMock);
    const headers = new Headers(init.headers);
    expect(init.method).toBe('GET');
    expect(headers.has('X-Offscreen-Quote')).toBe(false);
    expect(headers.has('Content-Type')).toBe(false);
    expect(init).not.toHaveProperty('body');
  });

  it('WH-4 sends Accept: application/json', async () => {
    const fetchMock = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockResolvedValue(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await requestJson(base);
    const [, init] = firstCall(fetchMock);
    expect(new Headers(init.headers).get('Accept')).toBe('application/json');
  });

  it('WH-5 invalid caller input is not reported as a transport failure', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const error = await requestJson({
      ...base,
      path: '//evil.test/api/x',
    }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(TypeError);
    expect(error).not.toBeInstanceOf(ApiError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['an empty owner tag', { ownerTag: '' }],
    ['a control character in the owner tag', { ownerTag: 'a\nb' }],
    ['a control character in the quote token', { quoteToken: 'q\r\n' }],
    ['a body that cannot be serialized', { body: { n: 1n } }],
    ['a malformed percent escape in the path', { path: '/api/a/%E0%A4%A' }],
    [
      'a path that climbs above the root once decoded',
      { path: '/api/a%2F..%2F..%2F..%2Fb' },
    ],
    ['a fragment', { path: '/api/a#x' }],
  ])(
    'WH-5 WH-1 refuses %s before any request, as a TypeError',
    async (_name, change) => {
      vi.stubGlobal('fetch', vi.fn());
      const error = await requestJson({ ...base, ...change }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(TypeError);
      expect(error).not.toBeInstanceOf(ApiError);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('WH-1 refuses paths outside /api/ before any request', async () => {
    vi.stubGlobal('fetch', vi.fn());
    for (const path of pathsOutsideApi) {
      await expect(requestJson({ ...base, path })).rejects.toBeInstanceOf(
        TypeError,
      );
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('WH-5 WH-15 invalid input is refused even when the caller has already aborted', async () => {
    vi.stubGlobal('fetch', vi.fn());
    await expect(
      requestJson({ ...base, ownerTag: '', signal: AbortSignal.abort() }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('acknowledgement', () => {
  it('WH-10 resolves to the parsed body for the expected status: a 200 GET and a 202 PUT', async () => {
    const fetchMock = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(json(200, { ok: true }))
      .mockResolvedValueOnce(json(202, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(requestJson(base)).resolves.toEqual({ ok: true });
    await expect(
      requestJson({
        ...base,
        path: '/api/stories/launches/one',
        method: 'PUT',
        body: { quoteToken: 'q' },
        expectedStatus: 202,
      }),
    ).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("WH-13 judges a refusal by the caller's problem schema", async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          json(403, { type: 'about:blank', status: 403, code: 'held' }),
        ),
    );
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 403,
      code: 'held',
    });
  });

  it('WH-18 sends one request when a command acknowledgement fails', async () => {
    const fetchMock = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockResolvedValue(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      requestJson({
        ...base,
        method: 'PUT',
        body: { quoteToken: 'q' },
        expectedStatus: 202,
      }),
    ).rejects.toMatchObject({ status: 200, code: 'unexpected_status' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('WH-18 a redirect fails the call, which was sent once', async () => {
    const fetchMock = vi.fn(() =>
      Promise.reject(new TypeError('unexpected redirect')),
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 0,
      code: 'transport',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('WH-11 an expected status with no body at all is malformed_response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(null, { status: 200 }))),
    );
    await expect(requestJson(base)).rejects.toMatchObject({
      code: 'malformed_response',
      status: 200,
    });
  });

  it('WH-20 an error message carries no body, path, owner tag or token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('secret-body', { status: 500 })),
    );
    const error = await requestJson({ ...base, quoteToken: 'tok-9' }).catch(
      (e: unknown) => e,
    );
    if (!(error instanceof Error)) {
      throw new Error('expected an Error');
    }
    for (const leaked of [
      'secret-body',
      '/api/stories/home',
      'owner-1',
      'tok-9',
    ]) {
      expect(error.message).not.toContain(leaked);
      expect(JSON.stringify(error)).not.toContain(leaked);
    }
  });

  it('WH-10 reads a body that arrives in pieces, even inside one character', async () => {
    const bytes = new TextEncoder().encode('{"ok":true,"name":"Zoë"}');
    const middle = bytes.indexOf(0xc3) + 1;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(bytes.slice(0, middle));
              controller.enqueue(bytes.slice(middle));
              controller.close();
            },
          }),
        ),
      ),
    );
    const accepted = vi.fn(schema.safeParse.bind(schema));
    await requestJson({ ...base, schema: { safeParse: accepted } });
    expect(accepted).toHaveBeenCalledWith({ ok: true, name: 'Zoë' });
  });

  it('WH-22 refuses a body above the response size limit', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          json(200, { ok: true, pad: 'x'.repeat(5 * 1024 * 1024) }),
        ),
    );
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 200,
      code: 'response_too_large',
    });
  });
});

describe('deadline and cancellation', () => {
  it('WH-14 uses the policy deadlines: 10s for GET and 15s for PUT and POST', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      return new AbortController().signal;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json(200, { ok: true }))),
    );
    await requestJson(base);
    await requestJson({ ...base, method: 'PUT', body: { n: 1 } });
    await requestJson({ ...base, method: 'POST', body: { n: 1 } });
    expect(timeout.mock.calls.map((call) => call[0])).toEqual([
      10_000, 15_000, 15_000,
    ]);
  });

  it('WH-15 an already aborted caller sends nothing and rejects with its reason', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const caller = new AbortController();
    const reason = new DOMException('stopped', 'AbortError');
    caller.abort(reason);
    await expect(requestJson({ ...base, signal: caller.signal })).rejects.toBe(
      reason,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('WH-15 caller cancellation before headers and while reading rejects with its reason', async () => {
    const reason = new DOMException('stopped', 'AbortError');
    const caller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit) => untilAborted(init)),
    );
    const pending = requestJson({ ...base, signal: caller.signal });
    caller.abort(reason);
    await expect(pending).rejects.toBe(reason);

    const caller2 = new AbortController();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(hang(200)));
    const reading = requestJson({ ...base, signal: caller2.signal });
    caller2.abort(reason);
    await expect(reading).rejects.toBe(reason);
  });

  it('WH-14 the deadline covers the headers and the body', async () => {
    const controllers: AbortController[] = [];
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      const controller = new AbortController();
      controllers.push(controller);
      return controller.signal;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit) => untilAborted(init)),
    );
    const pending = requestJson(base);
    controllers[0]?.abort(new DOMException('deadline', 'TimeoutError'));
    await expect(pending).rejects.toMatchObject({ status: 0, code: 'timeout' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(hang(200)));
    const reading = requestJson(base);
    controllers[1]?.abort(new DOMException('deadline', 'TimeoutError'));
    await expect(reading).rejects.toMatchObject({
      status: 200,
      code: 'timeout',
    });
  });

  it('WH-14 the deadline applies to a call that also has a caller signal', async () => {
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit) => untilAborted(init)),
    );
    const pending = requestJson({
      ...base,
      signal: new AbortController().signal,
    });
    deadline.abort(new DOMException('deadline', 'TimeoutError'));
    await expect(pending).rejects.toMatchObject({ status: 0, code: 'timeout' });
  });

  it('WH-16 keeps the status when the body read fails after the headers', async () => {
    const controllers: AbortController[] = [];
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      const controller = new AbortController();
      controllers.push(controller);
      return controller.signal;
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(hang(401)));
    const pending = requestJson(base);
    controllers[0]?.abort(new DOMException('deadline', 'TimeoutError'));
    await expect(pending).rejects.toMatchObject({
      status: 401,
      code: 'timeout',
    });

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(broken(404))
        .mockResolvedValueOnce(broken(503)),
    );
    const missing = await requestJson(base).then(
      () => null,
      (error: unknown) => error,
    );
    expect(missing).toMatchObject({ status: 404, code: 'transport' });
    expect(missing).not.toHaveProperty('problem');
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 503,
      code: 'transport',
    });
  });

  it('WH-17 a call with no response fails with transport and status 0', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 0,
      code: 'transport',
    });
  });
});

// WH-9 is met by the host's `fetch` instrumentation; Web's WEB-41 telemetry test proves it on the built server.
describe('server origin and cookie', () => {
  it('WH-6 WH-7 forwards only the supplied cookie to the supplied origin', async () => {
    const fetchMock = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockResolvedValue(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      requestJsonFromOrigin({
        ...base,
        origin: 'http://api.test',
        cookie: 'session=1',
      }),
    ).resolves.toEqual({ ok: true });
    const [url, init] = firstCall(fetchMock);
    expect(url).toBe('http://api.test/api/stories/home');
    expect(init.credentials).toBe('omit');
    expect(new Headers(init.headers).get('cookie')).toBe('session=1');
    await expect(
      requestJsonFromOrigin({
        ...base,
        origin: 'https://user:secret@api.test',
        cookie: 'session=1',
      }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('WH-6 an empty cookie sends no cookie header', async () => {
    const fetchMock = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockResolvedValue(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await requestJsonFromOrigin({
      ...base,
      origin: 'http://api.test',
      cookie: '',
    });
    const [, init] = firstCall(fetchMock);
    expect(new Headers(init.headers).has('cookie')).toBe(false);
  });

  it.each(unusableOrigins)(
    'WH-7 refuses the origin %s before any request',
    async (origin) => {
      vi.stubGlobal('fetch', vi.fn());
      await expect(
        requestJsonFromOrigin({ ...base, origin, cookie: 'session=1' }),
      ).rejects.toBeInstanceOf(TypeError);
      expect(fetch).not.toHaveBeenCalled();
    },
  );
});
