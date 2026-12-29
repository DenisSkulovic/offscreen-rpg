// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REQUESTED_PATH_HEADER } from './requested-path';
import {
  SessionBackendError,
  fetchSessionUser,
  findUser,
  requireUser,
} from './session';

const requestHeaders = vi.hoisted(() => ({
  current: new Headers(),
  failure: undefined as Error | undefined,
}));
vi.mock('next/headers', () => ({
  headers: () =>
    requestHeaders.failure
      ? Promise.reject(requestHeaders.failure)
      : Promise.resolve(requestHeaders.current),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));

const ownerTag = `v1.player.${'a'.repeat(64)}`;
const accountTag = `v1.account.${'b'.repeat(64)}`;
const user = {
  id: 'u1',
  name: 'N',
  email: 'n@example.com',
  ownerTag,
  accountTag,
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

type FetchCall = [url: string, init: RequestInit];
const fetchDouble = () =>
  vi.fn<(...call: FetchCall) => Promise<Response>>(() =>
    Promise.resolve(json(user)),
  );
function firstCall(double: ReturnType<typeof fetchDouble>): FetchCall {
  const call = double.mock.calls[0];
  if (!call) {
    throw new Error('fetch was not called');
  }
  return call;
}

describe('fetchSessionUser', () => {
  beforeEach(() => {
    vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('WEB-10 WEB-48 returns the validated user and sends only the cookie, uncached, without redirects, under a deadline', async () => {
    const fetchMock = fetchDouble();
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchSessionUser('session=1')).toEqual(user);
    const [url, init] = firstCall(fetchMock);
    expect(url).toBe('http://game-api:3001/api/me');
    expect(init.headers).toEqual({ cookie: 'session=1' });
    expect(init.cache).toBe('no-store');
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('WEB-12 WEB-48 gives up at the deadline and treats the session as unresolved', async () => {
    const deadline = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(deadline.signal);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => {
              reject(new Error('deadline'));
            });
          }),
      ),
    );
    const read = fetchSessionUser('session=1');
    deadline.abort();
    await expect(read).rejects.toBeInstanceOf(SessionBackendError);
    expect(timeout).toHaveBeenCalledExactlyOnceWith(10_000);
  });

  it('WEB-11 returns null only for an exact 401', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(null, { status: 401 }))),
    );
    expect(await fetchSessionUser('session=1')).toBeNull();
  });

  it.each([
    ['503', () => new Response(null, { status: 503 })],
    ['500', () => new Response(null, { status: 500 })],
    ['302 redirect', () => new Response(null, { status: 302 })],
    ['malformed JSON', () => new Response('{', { status: 200 })],
    ['invalid schema', () => json({ id: '', name: 'n', email: 'e' })],
    ['extra field', () => json({ ...user, token: 'x' })],
    [
      'missing owner tag',
      () => json({ id: 'u1', name: 'N', email: 'n@example.com' }),
    ],
    ['malformed owner tag', () => json({ ...user, ownerTag: 'u1' })],
  ])(
    'WEB-12 treats %s as a backend error, not a logout',
    async (_name, respond) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(respond())),
      );
      await expect(fetchSessionUser('session=1')).rejects.toBeInstanceOf(
        SessionBackendError,
      );
    },
  );

  it('WEB-12 treats a network failure or a redirect refusal as a backend error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('fetch failed'))),
    );
    await expect(fetchSessionUser('session=1')).rejects.toBeInstanceOf(
      SessionBackendError,
    );
  });

  it('WEB-6 WEB-10 uses the explicit development HTTPS origin, cookie only, with no fallback', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('API_INTERNAL_URL', 'https://127.0.0.1:3101');
    const fetchMock = fetchDouble();
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchSessionUser('session=1')).toEqual(user);
    const [url, init] = firstCall(fetchMock);
    expect(url).toBe('https://127.0.0.1:3101/api/me');
    expect(init.headers).toEqual({ cookie: 'session=1' });
  });

  it('WEB-12 treats a development API transport failure as backend error, not logout, without retry', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('API_INTERNAL_URL', 'https://127.0.0.1:3101');
    const fetchMock = vi.fn(async () =>
      Promise.reject(new TypeError('fetch failed')),
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchSessionUser('session=1')).rejects.toBeInstanceOf(
      SessionBackendError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    undefined,
    '',
    'http://example.com:3001',
    'http://127.0.0.1:3001',
    'https://127.0.0.1:3101',
  ])('WEB-12 does not fetch with an invalid binding (%s)', async (binding) => {
    if (binding === undefined) {
      vi.stubEnv('API_INTERNAL_URL', undefined);
    } else {
      vi.stubEnv('API_INTERNAL_URL', binding);
    }
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchSessionUser('session=1')).rejects.toBeInstanceOf(
      SessionBackendError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('WEB-46 distinct cookies never share a payload', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        const id = (new Headers(init.headers).get('cookie') ?? '').includes(
          'first',
        )
          ? 'first'
          : 'second';
        return Promise.resolve(
          json({
            id,
            name: id,
            email: `${id}@example.com`,
            ownerTag,
            accountTag,
          }),
        );
      }),
    );
    expect((await fetchSessionUser('session=first'))?.id).toBe('first');
    expect((await fetchSessionUser('session=second'))?.id).toBe('second');
  });

  it('WEB-11 a private page redirects to sign-in when the API answers 401', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(null, { status: 401 }))),
    );
    await expect(requireUser()).rejects.toThrow('NEXT_REDIRECT /sign-in');
  });

  it('WEB-57 the sign-in redirect names the requested path and query as its return destination', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(null, { status: 401 }))),
    );
    requestHeaders.current = new Headers({
      [REQUESTED_PATH_HEADER]: '/stories/s1?view=journal',
    });
    try {
      await expect(requireUser()).rejects.toThrow(
        'NEXT_REDIRECT /sign-in?returnTo=%2Fstories%2Fs1%3Fview%3Djournal',
      );
    } finally {
      requestHeaders.current = new Headers();
    }
  });
});

describe('findUser', () => {
  beforeEach(() => {
    vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
    requestHeaders.current = new Headers({ cookie: 'session=1' });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    requestHeaders.current = new Headers();
    requestHeaders.failure = undefined;
  });

  it("WEB-58 WEB-59 answers the person signed in under this request's cookie", async () => {
    const fetchMock = fetchDouble();
    vi.stubGlobal('fetch', fetchMock);
    expect(await findUser()).toEqual(user);
    expect(firstCall(fetchMock)[1].headers).toEqual({ cookie: 'session=1' });
  });

  it.each([
    ['signed out', 401],
    ['the session cannot be read', 503],
  ])('WEB-58 WEB-59 answers nobody when %s', async (_name, status) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(null, { status }))),
    );
    expect(await findUser()).toBeNull();
  });

  it('WEB-59 passes on any other error, such as the framework leaving a static render', async () => {
    const signal = new Error('dynamic server usage');
    requestHeaders.failure = signal;
    await expect(findUser()).rejects.toBe(signal);
  });
});
