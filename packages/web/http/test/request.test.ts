import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, requestJson } from '../src/index';
import { requestJsonFromOrigin } from '../src/request';

vi.mock('server-only', () => ({}));

type Row = { ok: true };

const schema = {
  safeParse(value: unknown) {
    if (
      value !== null &&
      typeof value === 'object' &&
      (value as { ok?: unknown }).ok === true
    ) {
      return { success: true as const, data: value as Row };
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('requestJson', () => {
  it('returns parsed data for a 200 GET and a 202 PUT', async () => {
    const fetchMock = vi
      .fn()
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

  it('sends the owner, JSON and quote headers on a same-origin path', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await requestJson({
      ...base,
      method: 'POST',
      body: { n: 1 },
      quoteToken: 'quote-1',
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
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
    expect(AbortSignal.timeout).toBeDefined();
  });

  it('uses a 10s deadline for GET and 15s for PUT', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      return new AbortController().signal;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(200, { ok: true })),
    );
    await requestJson(base);
    await requestJson({ ...base, method: 'PUT', body: { n: 1 } });
    expect(timeout.mock.calls.map((call) => call[0])).toEqual([10_000, 15_000]);
  });

  it('keeps a valid refusal status and launch_unknown certainty', async () => {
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
      certainAfter: '2030-01-01T00:00:00.000Z',
    });
  });

  it('propagates an already aborted caller without fetching', async () => {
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

  it('propagates caller cancellation before headers and while reading', async () => {
    const reason = new DOMException('stopped', 'AbortError');
    const caller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(init.signal?.reason),
          );
        });
      }),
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

  it('reports a deadline before headers and during a non-refusal body', async () => {
    const controllers: AbortController[] = [];
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      const controller = new AbortController();
      controllers.push(controller);
      return controller.signal;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(init.signal?.reason),
          );
        });
      }),
    );
    const pending = requestJson(base);
    controllers[0]?.abort(new DOMException('deadline', 'TimeoutError'));
    await expect(pending).rejects.toMatchObject({ status: 0, code: 'timeout' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(hang(200)));
    const reading = requestJson(base);
    controllers[1]?.abort(new DOMException('deadline', 'TimeoutError'));
    await expect(reading).rejects.toMatchObject({ status: 0, code: 'timeout' });
  });

  it('preserves 401 and 404 when the body cannot be consumed', async () => {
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
      code: 'invalid_problem',
    });

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(broken(401))
        .mockResolvedValueOnce(broken(404)),
    );
    await expect(requestJson(base)).rejects.toMatchObject({
      status: 401,
      code: 'invalid_problem',
    });
    const missing = await requestJson(base).then(
      () => null,
      (error: unknown) => error,
    );
    expect(missing).toMatchObject({ status: 404, code: 'invalid_problem' });
    expect(missing).not.toHaveProperty('certainAfter');
  });

  it('rejects redirects, bad paths, malformed success and the wrong 2xx', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('unexpected redirect');
    });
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
    ]) {
      await expect(requestJson({ ...base, path })).rejects.toMatchObject({
        code: 'transport',
      });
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

  it('does not trust an incomplete, mismatched or unpaired refusal', async () => {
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
    expect(absence).not.toHaveProperty('certainAfter');
  });

  it('calls Fetch once when a command acknowledgement fails', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { ok: true }));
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
  it('forwards only the supplied cookie to the supplied origin', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    const { requestJson: serverRequest } = await import('../src/server/index');
    await expect(
      serverRequest({
        ...base,
        origin: 'http://api.test',
        cookie: 'session=1',
      }),
    ).resolves.toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/api/stories/home');
    expect(init.credentials).toBe('omit');
    expect(new Headers(init.headers).get('cookie')).toBe('session=1');
    await expect(
      requestJsonFromOrigin({
        ...base,
        origin: 'https://user:secret@api.test',
        cookie: 'session=1',
      }),
    ).rejects.toMatchObject({ code: 'transport' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
