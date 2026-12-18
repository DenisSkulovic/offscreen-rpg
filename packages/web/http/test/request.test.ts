import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, isOwnerRefusal, requestJson } from '../src/index';
import { requestJsonFromOrigin } from '../src/request';

vi.mock('server-only', () => ({}));

interface Row {
  ok: true;
}

const schema = {
  safeParse(value: unknown) {
    if (
      value !== null &&
      typeof value === 'object' &&
      'ok' in value &&
      value.ok === true
    ) {
      const data: Row = { ok: value.ok };
      return { success: true as const, data };
    }
    return { success: false as const };
  },
};

const problemSchema = {
  safeParse(value: unknown) {
    if (value === null || typeof value !== 'object') {
      return { success: false as const };
    }
    const body = value as {
      type?: unknown;
      status?: unknown;
      code?: unknown;
      certainAfter?: unknown;
    };
    if (
      body.type !== 'about:blank' ||
      typeof body.status !== 'number' ||
      typeof body.code !== 'string' ||
      body.code.length === 0
    ) {
      return { success: false as const };
    }
    if (
      body.certainAfter !== undefined &&
      (body.code !== 'launch_unknown' || typeof body.certainAfter !== 'string')
    ) {
      return { success: false as const };
    }
    return {
      success: true as const,
      data: {
        status: body.status,
        code: body.code,
        ...(typeof body.certainAfter === 'string'
          ? { certainAfter: body.certainAfter }
          : {}),
      },
    };
  },
};

const base = {
  path: '/api/stories/home',
  ownerTag: 'owner-1',
  schema,
  problemSchema,
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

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

/** A fetch that never answers and rejects with its signal's reason, as Fetch does on abort. */
function firstCall(mock: {
  mock: { calls: [string, RequestInit][] };
}): [string, RequestInit] {
  const call = mock.mock.calls[0];
  if (!call) {
    throw new Error('fetch was not called');
  }
  return call;
}

function untilAborted(init: RequestInit): Promise<Response> {
  const { promise, reject } = Promise.withResolvers<Response>();
  init.signal?.addEventListener('abort', () => {
    reject(init.signal?.reason);
  });
  return promise;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('requestJson', () => {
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

  it('uses the policy deadlines: 10s for GET and 15s for PUT', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      return new AbortController().signal;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json(200, { ok: true }))),
    );
    await requestJson(base);
    await requestJson({ ...base, method: 'PUT', body: { n: 1 } });
    expect(timeout.mock.calls.map((call) => call[0])).toEqual([10_000, 15_000]);
  });

  it('WH-13 reports a valid refusal with its status, code and validated fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          json(403, {
            type: 'about:blank',
            status: 403,
            code: 'hold_not_permitted',
          }),
        )
        .mockResolvedValueOnce(
          json(404, {
            type: 'about:blank',
            status: 404,
            code: 'launch_unknown',
            certainAfter: '2030-01-01T00:00:00.000Z',
          }),
        ),
    );
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 403,
      code: 'hold_not_permitted',
    });
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 404,
      code: 'launch_unknown',
      problem: { certainAfter: '2030-01-01T00:00:00.000Z' },
    });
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

  it('WH-1 WH-11 WH-12 WH-18 refuses redirects, paths outside /api/, malformed success and another 2xx', async () => {
    const fetchMock = vi.fn(() =>
      Promise.reject(new TypeError('unexpected redirect')),
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 0,
      code: 'transport',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.stubGlobal('fetch', vi.fn());
    for (const path of [
      'https://evil.test/api/stories',
      '//evil.test/api/stories',
      '/api/../secrets',
      '/api/%2e%2e/secrets',
      '/api/a%2Fb/../../secrets',
      '/api/stories/..\\etc',
      '/api/stories/\u0000',
      '/api/stories/home#top',
    ]) {
      await expect(requestJson({ ...base, path })).rejects.toBeInstanceOf(
        TypeError,
      );
    }
    expect(fetch).not.toHaveBeenCalled();

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('not-json', { status: 200 }))
        .mockResolvedValueOnce(json(200, { ok: false }))
        .mockResolvedValueOnce(json(200, { ok: true })),
    );
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 200,
      code: 'malformed_response',
    });
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 200,
      code: 'malformed_response',
    });
    await expect(
      requestJson({ ...base, expectedStatus: 202 }),
    ).rejects.toMatchObject({ status: 200, code: 'unexpected_status' });
  });

  it('WH-13 an incomplete or mismatched problem document is invalid_problem', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(json(403, { code: 'forbidden' }))
        .mockResolvedValueOnce(
          json(403, { type: 'about:blank', status: 400, code: 'forbidden' }),
        )
        .mockResolvedValueOnce(new Response('', { status: 401 }))
        .mockResolvedValueOnce(
          json(404, {
            type: 'about:blank',
            status: 404,
            code: 'launch_not_admitted',
          }),
        ),
    );
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 403,
      code: 'invalid_problem',
    });
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 403,
      code: 'invalid_problem',
    });
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 401,
      code: 'invalid_problem',
    });
    const absence = await requestJson(base).then(
      () => null,
      (error: unknown) => error,
    );
    expect(absence).toBeInstanceOf(ApiError);
    expect(absence).toMatchObject({ status: 404, code: 'launch_not_admitted' });
    expect(absence).not.toHaveProperty('problem.certainAfter');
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
});

describe('server request', () => {
  it('WH-6 WH-7 forwards only the supplied cookie to the supplied origin', async () => {
    const fetchMock = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockResolvedValue(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    const { requestJson: serverRequest } = await import('../src/server/index');
    await expect(
      serverRequest({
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
});

describe('request contract', () => {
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

  it.each([
    'not a url',
    'ftp://api.test',
    'http://api.test/base',
    'http://api.test/?q=1',
    'http://api.test/#h',
  ])('WH-7 refuses the origin %s before any request', async (origin) => {
    vi.stubGlobal('fetch', vi.fn());
    await expect(
      requestJsonFromOrigin({ ...base, origin, cookie: 'session=1' }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(fetch).not.toHaveBeenCalled();
  });

  // WH-9 is met by the host's `fetch` instrumentation; Web's WEB-41 telemetry test proves it on the built server.

  it('WH-23 anything that is not an error object is not an owner refusal', () => {
    expect(isOwnerRefusal(null)).toBe(false);
    expect(isOwnerRefusal('401')).toBe(false);
    expect(isOwnerRefusal(undefined)).toBe(false);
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

  it('WH-23 classifies 401 and 409 web_owner_changed as owner refusals', () => {
    expect(isOwnerRefusal({ status: 401, code: 'x' })).toBe(true);
    expect(isOwnerRefusal({ status: 409, code: 'web_owner_changed' })).toBe(
      true,
    );
    expect(isOwnerRefusal({ status: 404, code: 'web_owner_changed' })).toBe(
      false,
    );
    expect(isOwnerRefusal(new ApiError(409, 'busy'))).toBe(false);
  });

  it('WH-13 passes other validated problem fields through without interpreting codes', async () => {
    const wide = {
      safeParse(value: unknown) {
        if (
          value !== null &&
          typeof value === 'object' &&
          'status' in value &&
          typeof value.status === 'number' &&
          'code' in value &&
          typeof value.code === 'string' &&
          'retryAt' in value &&
          typeof value.retryAt === 'string'
        ) {
          return {
            success: true as const,
            data: {
              status: value.status,
              code: value.code,
              retryAt: value.retryAt,
            },
          };
        }
        return { success: false as const };
      },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        json(409, {
          type: 'about:blank',
          status: 409,
          code: 'busy',
          retryAt: 'soon',
        }),
      ),
    );
    await expect(
      requestJson({ ...base, problemSchema: wide }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'busy',
      problem: { retryAt: 'soon' },
    });
  });

  it('WH-17 a call with no response fails with transport and status 0', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 0,
      code: 'transport',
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
