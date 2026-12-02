// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NestAbortedError,
  NestOwnerChangedError,
  NestProtocolError,
  NestTransientError,
} from './nest-errors';

const TAG = `v1.player.${'a'.repeat(64)}`;
const OTHER = `v1.player.${'b'.repeat(64)}`;
const ORIGIN = 'http://game-api.offscreen-dev-3.svc.cluster.local:3001';
const FLAG = JSON.stringify({ version: 1, slotId: 'dev-3' });
const ENV = {
  OFFSCREEN_WEB_ARTIFACT_PROFILE: 'dev-slot',
  OFFSCREEN_WEB_PROFILE: 'dev-slot',
  OFFSCREEN_DEV_SLOT: 'dev-3',
  OFFSCREEN_WEB_API_NAMESPACE: 'offscreen-dev-3',
  OFFSCREEN_D08_WEB_FIXTURE: FLAG,
};

const mocks = vi.hoisted(() => ({ requireViewer: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  }),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('next/headers', () => ({ headers: vi.fn(), cookies: vi.fn() }));
vi.mock('@/src/server/viewer', () => ({ requireViewer: mocks.requireViewer }));

import { readD08Fixture } from './d08-reader';

const ctx = (
  over: Partial<{
    cookie: string;
    purpose: 'player' | 'staff';
    ownerTag: string;
  }> = {},
) => ({
  cookie: 'session=1',
  purpose: 'player' as const,
  ownerTag: TAG,
  ...over,
});

function d08(
  status: number,
  body: string | null,
  opts: { tag?: string | null; marked?: boolean; type?: string } = {},
): Response {
  const headers = new Headers();
  if (opts.marked !== false) headers.set('x-offscreen-web-protocol', '1');
  headers.set('content-type', opts.type ?? 'application/json; charset=utf-8');
  if (opts.tag !== null && opts.tag !== undefined)
    headers.set('x-offscreen-owner', opts.tag);
  return new Response(body, { status, headers });
}
const alphaOk = (tag = TAG) =>
  d08(200, '{"fixtureId":"alpha","label":"Alpha fixture"}', { tag });
const betaOk = (tag = TAG) =>
  d08(200, '{"fixtureId":"beta","label":"Beta fixture"}', { tag });
const err = (status: number, code: string) =>
  d08(status, JSON.stringify({ code }));

function stubFetch(
  impl: (url: string, init: RequestInit) => Response | Promise<Response>,
) {
  const mock = vi.fn(async (url: string, init: RequestInit) => impl(url, init));
  vi.stubGlobal('fetch', mock);
  return mock;
}

const KEYS = Object.keys(ENV);
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
function setEnv(env: Record<string, string | undefined>) {
  for (const k of KEYS) delete process.env[k];
  for (const [k, v] of Object.entries(env))
    if (v !== undefined) process.env[k] = v;
}

beforeEach(() => setEnv(ENV));
afterEach(() => {
  vi.unstubAllGlobals();
  mocks.requireViewer.mockReset();
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('readD08Fixture', () => {
  it('reads the literal path at the derived origin with cookie and owner snapshot only', async () => {
    const fetchMock = stubFetch(() => alphaOk());
    const outcome = await readD08Fixture(ctx(), 'alpha');
    expect(outcome).toEqual({
      kind: 'ok',
      dto: { fixtureId: 'alpha', label: 'Alpha fixture' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${ORIGIN}/api/application/v1/fixtures/alpha`);
    expect(init.method).toBe('GET');
    expect(init.redirect).toBe('error');
    expect(init.cache).toBe('no-store');
    expect(init.body).toBeUndefined();
    expect(init.headers).toEqual({
      cookie: 'session=1',
      'x-offscreen-owner': TAG,
    });
  });

  it('refuses a staff purpose or malformed tag before any fetch', async () => {
    const fetchMock = stubFetch(() => alphaOk());
    await expect(
      readD08Fixture(
        ctx({ purpose: 'staff', ownerTag: `v1.staff.${'c'.repeat(64)}` }),
        'alpha',
      ),
    ).rejects.toBeInstanceOf(NestProtocolError);
    await expect(
      readD08Fixture(ctx({ ownerTag: 'v1.player.zz' }), 'alpha'),
    ).rejects.toBeInstanceOf(NestProtocolError);
    await expect(
      readD08Fixture(ctx(), 'compute' as unknown as 'alpha'),
    ).rejects.toBeInstanceOf(NestProtocolError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a missing, wrong-profile or invalid binding before any fetch', async () => {
    const fetchMock = stubFetch(() => alphaOk());
    const bad: Array<Record<string, string | undefined>> = [
      { ...ENV, OFFSCREEN_D08_WEB_FIXTURE: undefined },
      { ...ENV, OFFSCREEN_WEB_ARTIFACT_PROFILE: 'release-edge' },
      { ...ENV, OFFSCREEN_WEB_ARTIFACT_PROFILE: 'local' },
      { ...ENV, OFFSCREEN_DEV_SLOT: 'dev-4' },
      { ...ENV, OFFSCREEN_D08_WEB_FIXTURE: '{"slotId":"dev-3","version":1}' },
    ];
    for (const env of bad) {
      setEnv(env);
      await expect(readD08Fixture(ctx(), 'alpha')).rejects.toBeInstanceOf(
        NestTransientError,
      );
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('classifies denied, changed, unavailable and refused without throwing payloads', async () => {
    const cases: Array<[Response, unknown]> = [
      [err(401, 'unauthenticated'), { kind: 'denied' }],
      [err(409, 'web_owner_changed'), { kind: 'changed' }],
      [err(503, 'web_unavailable'), { kind: 'unavailable' }],
      [
        err(404, 'web_not_found'),
        { kind: 'refused', status: 404, code: 'web_not_found' },
      ],
    ];
    for (const [response, expected] of cases) {
      stubFetch(() => response);
      expect(await readD08Fixture(ctx(), 'alpha')).toEqual(expected);
    }
  });

  it('treats unmarked, foreign-tag, wrong-route and HTML replies as protocol', async () => {
    const cases = [
      d08(200, '{"fixtureId":"alpha","label":"Alpha fixture"}', {
        tag: TAG,
        marked: false,
      }),
      alphaOk(OTHER),
      betaOk(),
      d08(200, '<html></html>', { tag: TAG, type: 'text/html' }),
      d08(302, null),
      d08(401, '{"code":"unauthenticated"}', { marked: false }),
    ];
    for (const response of cases) {
      stubFetch(() => response);
      expect(await readD08Fixture(ctx(), 'alpha')).toEqual({
        kind: 'protocol',
      });
    }
  });

  it('does not follow a redirect: a rejected fetch is unavailable with one call', async () => {
    const fetchMock = stubFetch(() => {
      throw new TypeError('redirect mode is set to error');
    });
    expect(await readD08Fixture(ctx(), 'beta')).toEqual({
      kind: 'unavailable',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('bounds the body at 4096 bytes', async () => {
    stubFetch(() => d08(200, 'x'.repeat(4097), { tag: TAG }));
    expect(await readD08Fixture(ctx(), 'alpha')).toEqual({ kind: 'protocol' });
  });

  it('throws NestAbortedError for caller abort and unavailable for the deadline', async () => {
    stubFetch(
      (_url, init) =>
        new Promise<Response>((_, reject) => {
          if (init.signal!.aborted) reject(new Error('aborted'));
          else
            init.signal!.addEventListener('abort', () =>
              reject(new Error('aborted')),
            );
        }),
    );
    const controller = new AbortController();
    const pending = readD08Fixture(ctx(), 'alpha', controller.signal);
    pending.catch(() => undefined);
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(NestAbortedError);

    // Deadline: the 5s budget signal fires (AbortSignal.timeout is native, so substitute it).
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation(() =>
        AbortSignal.abort(new DOMException('t', 'TimeoutError')),
      );
    try {
      const timed = await readD08Fixture(ctx(), 'alpha');
      expect(timed).toEqual({ kind: 'unavailable' });
      expect(timeout).toHaveBeenCalledWith(5000);
    } finally {
      timeout.mockRestore();
    }
  });
});

describe('D08FixturePage admission', () => {
  async function renderPage() {
    const { default: Page } =
      await import('@/app/(authenticated)/d08-fixture/page');
    return Page();
  }
  const viewer = () => ({
    ...ctx(),
    user: { id: 'u', name: 'n', email: 'e@x.y' },
  });

  it('is notFound when the binding is disabled and reads nothing', async () => {
    setEnv({ ...ENV, OFFSCREEN_D08_WEB_FIXTURE: undefined });
    const fetchMock = stubFetch(() => alphaOk());
    await expect(renderPage()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mocks.requireViewer).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is notFound on release and local profiles', async () => {
    for (const profile of ['release-edge', 'local']) {
      setEnv({ ...ENV, OFFSCREEN_WEB_ARTIFACT_PROFILE: profile });
      await expect(renderPage()).rejects.toThrow('NEXT_NOT_FOUND');
    }
    expect(mocks.requireViewer).not.toHaveBeenCalled();
  });

  it('reads alpha then beta serially and serializes only DTOs and the owner tag', async () => {
    mocks.requireViewer.mockResolvedValue(viewer());
    const urls: string[] = [];
    stubFetch((url) => {
      urls.push(url);
      return url.endsWith('/alpha') ? alphaOk() : betaOk();
    });
    const element = (await renderPage()) as {
      props: {
        purpose: string;
        tag: string;
        children: { props: Record<string, unknown> };
      };
    };
    expect(urls).toEqual([
      `${ORIGIN}/api/application/v1/fixtures/alpha`,
      `${ORIGIN}/api/application/v1/fixtures/beta`,
    ]);
    expect(element.props.purpose).toBe('player');
    expect(element.props.tag).toBe(TAG);
    const view = element.props.children.props;
    expect(view).toEqual({
      initialAlpha: {
        kind: 'ok',
        dto: { fixtureId: 'alpha', label: 'Alpha fixture' },
      },
      initialBeta: {
        kind: 'ok',
        dto: { fixtureId: 'beta', label: 'Beta fixture' },
      },
    });
    expect(JSON.stringify(element)).not.toContain('session=1');
    expect(JSON.stringify(element)).not.toContain('e@x.y');
  });

  it('renders neutral on 404 and aborts with no private subtree on every other outcome', async () => {
    mocks.requireViewer.mockResolvedValue(viewer());
    stubFetch(() => err(404, 'web_not_found'));
    const element = (await renderPage()) as {
      props: { children: { props: Record<string, unknown> } };
    };
    expect(element.props.children.props).toEqual({
      initialAlpha: { kind: 'neutral' },
      initialBeta: { kind: 'neutral' },
    });

    const failing: Array<[Response, unknown]> = [
      [err(401, 'unauthenticated'), /NEXT_REDIRECT:\/sign-in/],
      [err(409, 'web_owner_changed'), NestOwnerChangedError],
      [err(503, 'web_unavailable'), NestTransientError],
      [alphaOk(OTHER), NestProtocolError],
      [d08(200, '<html></html>', { type: 'text/html' }), NestProtocolError],
      [err(403, 'web_forbidden'), NestTransientError],
    ];
    for (const [response, expected] of failing) {
      const fetchMock = stubFetch(() => response);
      const run = renderPage();
      if (expected instanceof RegExp)
        await expect(run).rejects.toThrow(expected);
      else await expect(run).rejects.toBeInstanceOf(expected as typeof Error);
      // Beta is never read once alpha fails.
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });
});
